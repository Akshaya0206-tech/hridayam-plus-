"""Referrals, slots, appointments, Echo results and ASHA follow-up."""
import uuid
from datetime import date, datetime, time, timedelta
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, File, Query, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import case, func, select
from sqlalchemy.orm import selectinload

from app.api.deps import AnyUser, Asha, Clinical, Db, Echo, PageNo, PageSize, PhcClinical, paginate
from app.core.clock import now
from app.core.config import get_settings
from app.core.errors import AppError, Conflict, Invalid, NotFound, WorkflowError
from app.models import Appointment, AppointmentSlot, EchoFacility, EchoResult, FollowUpTask, Referral, Screening
from app.schemas.inputs import BookIn, EchoResultIn, FollowUpIn, ReasonIn, RescheduleIn, SlotBlockIn
from app.schemas.serializers import appointment_out, referral_out, result_out, task_out
from app.security.access import echo_ids, get_referral, get_task, scope_referrals
from app.security.roles import ASHA
from app.services import follow_up
from app.services.capacity.engine import echo_status, review_capacity
from app.services.capacity.slots import ensure_slots
from app.services.governance.audit import audit
from app.services.notifications.service import notify_admins_once_today
from app.services.referrals import results, scheduling
from app.services.screening import workflow

router = APIRouter()


@router.get("/referrals", tags=["Referral management"])
def list_referrals(user: Clinical, db: Db, status: Annotated[list[str] | None, Query()] = None, priority: str | None = None,
                   q: str = "", page: PageNo = 1, page_size: PageSize = 20):
    query = scope_referrals(select(Referral), db, user)
    if status:
        query = query.where(Referral.status.in_(status))
    if priority:
        query = query.where(Referral.priority == priority)
    if q.strip():
        query = query.join(Screening).where(Screening.code.ilike(f"%{q.strip()}%") | Referral.code.ilike(f"%{q.strip()}%"))
    query = query.order_by(case((Referral.status == "completed", 1), else_=0), Referral.priority, Referral.target_date).options(
        selectinload(Referral.appointments), selectinload(Referral.result))
    return paginate(db, query, page, page_size, lambda r: referral_out(r, user))


@router.get("/referrals/{referral_id}", tags=["Referral management"])
def referral_detail(referral_id: str, user: Clinical, db: Db):
    referral = get_referral(db, user, referral_id)
    audit(db, user, "referral.opened", "referral", referral.id)
    db.commit()
    return referral_out(referral, user)


def _done(db, referral_id: str, user):
    db.commit()
    db.expire_all()
    # An Echo doctor may move a booking away from their own facility only if both are theirs, so this lookup is safe.
    return referral_out(get_referral(db, user, referral_id), user)


@router.get("/referrals/{referral_id}/slots", tags=["Appointment booking"])
def referral_slots(referral_id: str, user: Clinical, db: Db):
    out = scheduling.available_slots(db, get_referral(db, user, referral_id))
    if user.role_code == "echo_doctor":
        mine = echo_ids(db, user)
        out["facilities"] = [f for f in out["facilities"] if f["echo_facility_id"] in mine]
    db.commit()
    return out


@router.post("/referrals/{referral_id}/book", status_code=201, tags=["Appointment booking"])
def book(referral_id: str, body: BookIn, user: Clinical, db: Db):
    scheduling.book(db, get_referral(db, user, referral_id), body.slot_id, user)
    return _done(db, referral_id, user)


@router.post("/referrals/{referral_id}/waitlist", tags=["Appointment booking"])
def waitlist(referral_id: str, user: PhcClinical, db: Db):
    """Appointment unavailable: keep the approved referral open and tell the programme team."""
    referral = get_referral(db, user, referral_id)
    if referral.status not in ("awaiting_booking", "missed"):
        raise WorkflowError("This referral is not waiting for a booking.")
    workflow.add_event(db, referral.screening, user, "Appointment unavailable", "Referral kept on the waiting list")
    notify_admins_once_today(db, "capacity_shortage", f"No Echo slot within target: {referral.echo_facility.facility.name}",
                             f"A {referral.priority} referral has no slot before its target date.", "/admin/capacity")
    audit(db, user, "referral.waitlisted", "referral", referral.id)
    review_capacity(db, referral.echo_facility)
    return _done(db, referral_id, user)


# ---- appointments and slots ----------------------------------------------------
def _appointment(db, user, appointment_id: str) -> Appointment:
    appointment = db.get(Appointment, appointment_id)
    if not appointment:
        raise NotFound("Appointment not found.")
    get_referral(db, user, appointment.referral_id)
    return appointment


@router.get("/appointments", tags=["Appointment booking"])
def list_appointments(user: Clinical, db: Db, date_from: date, date_to: date, status: Annotated[list[str] | None, Query()] = None):
    if (date_to - date_from).days > 92:
        raise Invalid("Choose a period of up to 92 days.")
    query = select(Appointment).join(AppointmentSlot).where(
        Appointment.referral_id.in_(scope_referrals(select(Referral.id), db, user)),
        AppointmentSlot.starts_at.between(datetime.combine(date_from, time.min), datetime.combine(date_to, time.max)),
    )
    query = query.where(Appointment.status.in_(status or ["booked", "completed", "missed"]))
    return {"items": [appointment_out(a, True) for a in db.scalars(query.order_by(AppointmentSlot.starts_at)).all()]}


@router.post("/appointments/{appointment_id}/reschedule", tags=["Appointment booking"])
def reschedule(appointment_id: str, body: RescheduleIn, user: Clinical, db: Db):
    appointment = _appointment(db, user, appointment_id)
    scheduling.reschedule(db, appointment, body.slot_id, body.reason, user)
    return _done(db, appointment.referral_id, user)


@router.post("/appointments/{appointment_id}/cancel", tags=["Appointment booking"])
def cancel(appointment_id: str, body: ReasonIn, user: Clinical, db: Db):
    appointment = _appointment(db, user, appointment_id)
    scheduling.cancel(db, appointment, body.reason, user)
    return _done(db, appointment.referral_id, user)


@router.post("/appointments/{appointment_id}/missed", tags=["Appointment booking"])
def missed(appointment_id: str, user: Echo, db: Db):
    appointment = _appointment(db, user, appointment_id)
    scheduling.mark_missed(db, appointment, user)
    return _done(db, appointment.referral_id, user)


@router.get("/slots", tags=["Appointment booking"])
def my_slots(user: Echo, db: Db, date_from: date, date_to: date):
    if (date_to - date_from).days > 31:
        raise Invalid("Choose a period of up to 31 days.")
    out = []
    for echo in db.scalars(select(EchoFacility).where(EchoFacility.id.in_(echo_ids(db, user)))).all():
        ensure_slots(db, echo)
        rows = db.scalars(select(AppointmentSlot).where(
            AppointmentSlot.echo_facility_id == echo.id,
            AppointmentSlot.starts_at.between(datetime.combine(date_from, time.min), datetime.combine(date_to, time.max)),
        ).order_by(AppointmentSlot.starts_at).options(selectinload(AppointmentSlot.appointments))).all()
        for s in rows:
            live = next((a for a in s.appointments if a.status in ("booked", "completed", "missed")), None)
            out.append({"id": s.id, "starts_at": s.starts_at, "ends_at": s.ends_at, "is_blocked": s.is_blocked, "block_reason": s.block_reason,
                        "facility": echo.facility.name, "is_past": s.starts_at <= now(),
                        "appointment": appointment_out(live, True) if live else None})
    db.commit()
    return {"items": out}


@router.patch("/slots/{slot_id}", tags=["Appointment booking"])
def block_slot(slot_id: str, body: SlotBlockIn, user: Echo, db: Db):
    slot = db.get(AppointmentSlot, slot_id)
    if not slot or slot.echo_facility_id not in echo_ids(db, user):
        raise NotFound("Appointment slot not found.")
    if body.blocked and any(a.status == "booked" for a in slot.appointments):
        raise Conflict("Reschedule the booked patient before closing this slot.")
    slot.is_blocked, slot.block_reason = body.blocked, body.reason if body.blocked else None
    audit(db, user, "slot.blocked" if body.blocked else "slot.opened", "appointment_slot", slot.id)
    db.flush()
    review_capacity(db, slot.echo_facility)
    db.commit()
    return {"id": slot.id, "is_blocked": slot.is_blocked}


@router.get("/echo/capacity", tags=["Capacity management"])
def my_echo_capacity(user: Echo, db: Db):
    rows = db.scalars(select(EchoFacility).where(EchoFacility.id.in_(echo_ids(db, user)))).all()
    out = []
    for echo in rows:
        out.append({**echo_status(db, echo), "slot_minutes": echo.slot_minutes})
    db.commit()
    return {"items": out}


# ---- Echo results --------------------------------------------------------------
@router.put("/referrals/{referral_id}/result", tags=["Echo results"])
def save_result(referral_id: str, body: EchoResultIn, user: Echo, db: Db):
    results.save_draft(db, get_referral(db, user, referral_id), body, user)
    return _done(db, referral_id, user)


@router.post("/referrals/{referral_id}/result/finalise", tags=["Echo results"])
def finalise_result(referral_id: str, user: Echo, db: Db):
    results.finalise(db, get_referral(db, user, referral_id), user)
    return _done(db, referral_id, user)


SIGNATURES = {".pdf": b"%PDF", ".png": b"\x89PNG", ".jpg": b"\xff\xd8\xff", ".jpeg": b"\xff\xd8\xff"}


@router.post("/referrals/{referral_id}/result/report", tags=["Echo results"])
def upload_report(referral_id: str, user: Echo, db: Db, file: Annotated[UploadFile, File(description="PDF, PNG or JPEG")]):
    referral = get_referral(db, user, referral_id)
    if not referral.result or referral.result.status == "final":
        raise WorkflowError("Save a draft result before attaching the report. Final results cannot be changed.")
    suffix = Path(file.filename or "").suffix.lower()
    limit = get_settings().max_upload_mb * 1024 * 1024
    content = file.file.read(limit + 1)
    if len(content) > limit:
        raise AppError(f"The file is larger than {get_settings().max_upload_mb} MB.", code="file_too_large", status=413)
    # Check the content, not just the name the browser sent.
    if suffix not in SIGNATURES or not content.startswith(SIGNATURES[suffix]):
        raise AppError("Upload the report as a PDF, PNG or JPEG file.", code="unsupported_file", status=415)
    folder = get_settings().storage_dir / "reports"
    folder.mkdir(parents=True, exist_ok=True)
    stored = f"{uuid.uuid4()}{suffix}"
    (folder / stored).write_bytes(content)
    if referral.result.report_path:
        (folder / referral.result.report_path).unlink(missing_ok=True)
    referral.result.report_name, referral.result.report_path = Path(file.filename).name[:160], stored
    audit(db, user, "echo_result.report_uploaded", "referral", referral.id)
    return _done(db, referral_id, user)


@router.get("/referrals/{referral_id}/result/report", tags=["Echo results"])
def download_report(referral_id: str, user: Clinical, db: Db):
    result = get_referral(db, user, referral_id).result
    if not result or not result.report_path or (result.status != "final" and user.role_code != "echo_doctor"):
        raise NotFound("No report is attached.")
    path = get_settings().storage_dir / "reports" / result.report_path
    if not path.is_file():
        raise NotFound("The report file is missing.")
    audit(db, user, "echo_result.report_opened", "referral", referral_id)
    db.commit()
    return FileResponse(path, filename=result.report_name, headers={"X-Content-Type-Options": "nosniff"})


@router.get("/echo-results", tags=["Echo results"])
def list_results(user: Clinical, db: Db, page: PageNo = 1, page_size: PageSize = 20):
    query = select(EchoResult).join(Referral).where(
        EchoResult.status == "final", EchoResult.referral_id.in_(scope_referrals(select(Referral.id), db, user))
    ).order_by(EchoResult.finalised_at.desc()).options(selectinload(EchoResult.referral))
    return paginate(db, query, page, page_size, lambda r: {**result_out(r), "referral": referral_out(r.referral, user)})


# ---- ASHA follow-up --------------------------------------------------------------
@router.get("/follow-ups", tags=["Follow-up tasks"])
def list_follow_ups(user: AnyUser, db: Db, status: str | None = None, kind: str | None = None, screening_id: str | None = None):
    query = select(FollowUpTask)
    if user.role_code == ASHA:
        query = query.where(FollowUpTask.asha_id == user.id)
    else:
        allowed = scope_referrals(select(Referral.screening_id), db, user)
        query = query.where(FollowUpTask.screening_id.in_(allowed))
    if status:
        query = query.where(FollowUpTask.status == status)
    if kind:
        query = query.where(FollowUpTask.kind == kind)
    if screening_id:
        query = query.where(FollowUpTask.screening_id == screening_id)
    rows = db.scalars(query.order_by(case((FollowUpTask.status == "open", 0), else_=1), FollowUpTask.due_date).limit(200)).all()
    return {"items": [task_out(t) for t in rows]}


@router.get("/follow-ups/summary", tags=["Follow-up tasks"])
def follow_up_summary(user: Asha, db: Db):
    mine = select(FollowUpTask).where(FollowUpTask.asha_id == user.id)
    count = lambda q: db.scalar(select(func.count()).select_from(q.subquery()))  # noqa: E731
    week = now().date() + timedelta(days=7)
    return {
        "patients": db.scalar(select(func.count(func.distinct(Screening.patient_id))).select_from(FollowUpTask).join(Screening).where(FollowUpTask.asha_id == user.id)),
        "upcoming": count(mine.where(FollowUpTask.kind == "attend_echo", FollowUpTask.status == "open")),
        "missed": count(mine.where(FollowUpTask.kind == "missed_echo", FollowUpTask.status == "open")),
        "pending": count(mine.where(FollowUpTask.status == "open")),
        "due_this_week": count(mine.where(FollowUpTask.status == "open", FollowUpTask.due_date <= week)),
        "completed": count(mine.where(FollowUpTask.status == "completed")),
    }


@router.get("/follow-ups/{task_id}", tags=["Follow-up tasks"])
def follow_up_detail(task_id: str, user: AnyUser, db: Db):
    task = get_task(db, user, task_id)
    audit(db, user, "follow_up.opened", "follow_up_task", task.id)
    db.commit()
    return task_out(task, user)


@router.post("/follow-ups/{task_id}/actions", tags=["Follow-up tasks"])
def follow_up_action(task_id: str, body: FollowUpIn, user: Asha, db: Db):
    follow_up.record_action(db, get_task(db, user, task_id), user, body.action, body.note, body.base_version)
    db.commit()
    db.expire_all()
    return task_out(get_task(db, user, task_id), user)

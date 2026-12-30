"""Landing-page counts for each clinical role, plus notifications, guidelines and offline sync."""
from datetime import datetime, time, timedelta

from fastapi import APIRouter
from sqlalchemy import func, select, update

from app.api.deps import AnyUser, Db, Doctor, Echo, Nurse, PageNo, PageSize, paginate
from app.core.clock import now, today
from app.core.errors import NotFound
from app.models import (
    Appointment, AppointmentSlot, EcgInference, EcgRecording, EchoFacility, EchoResult, EmergencyEscalation, GuidelineDocument, JourneyEvent, Notification, Referral,
    Screening, SyncRecord,
)
from app.schemas.inputs import DraftNoteIn, SearchIn, SyncBatchIn
from app.security.access import assigned_to, echo_ids, scope_screenings
from app.services import sync as sync_service
from app.services.capacity.slots import ensure_slots
from app.services.guidelines import service as guidelines
from app.services.screening.intake import nurse_facility
from app.services.screening.worklist import worklist

router = APIRouter()


def _count(db, query) -> int:
    return db.scalar(select(func.count()).select_from(query.subquery()))


@router.get("/dashboards/nurse", tags=["Dashboards"])
def nurse_dashboard(user: Nurse, db: Db):
    facility = nurse_facility(db, user)
    mine = scope_screenings(select(Screening.id), db, user)
    status = lambda *names: _count(db, mine.where(Screening.status.in_(names)))  # noqa: E731
    recent = select(JourneyEvent).where(JourneyEvent.screening_id.in_(mine)).order_by(JourneyEvent.created_at.desc(), JourneyEvent.seq.desc()).limit(6)
    codes = dict(db.execute(select(Screening.id, Screening.code).where(Screening.id.in_(recent.with_only_columns(JourneyEvent.screening_id)))).all())
    return {
        "ai_enabled": facility.ai_enabled, "ai_pause_reason": facility.ai_pause_reason,
        "todo": _count(db, worklist(mine, user.role_code, "todo")), "waiting": _count(db, worklist(mine, user.role_code, "waiting")),
        "started_today": _count(db, mine.where(Screening.created_at >= datetime.combine(today(), time.min))),
        "ecg_pending": status("eligible", "ecg_recorded", "repeat_ecg"), "awaiting_review": status("awaiting_review"), "to_book": status("referral_approved", "appointment_missed"),
        "activity": [{"id": e.id, "screening_id": e.screening_id, "code": codes[e.screening_id], "step": e.step, "actor": e.actor_name, "created_at": e.created_at}
                     for e in db.scalars(recent).all()],
    }


@router.get("/dashboards/doctor", tags=["Dashboards"])
def doctor_dashboard(user: Doctor, db: Db, everyone: bool = False):
    phc = scope_screenings(select(Screening.id), db, user)
    shown = phc if everyone else phc.where(assigned_to(user))
    return {
        "emergencies": _count(db, select(EmergencyEscalation.id).where(EmergencyEscalation.status == "open", EmergencyEscalation.screening_id.in_(phc))),
        **{part: _count(db, worklist(shown, user.role_code, part)) for part in ("todo", "waiting", "finished")},
        "awaiting_review": _count(db, shown.where(Screening.status == "awaiting_review")),
        # A case counts once, by its latest recording.
        "flagged": _count(db, shown.where(Screening.status == "awaiting_review", select(EcgInference.outcome).join(EcgRecording).where(
            EcgRecording.screening_id == Screening.id).order_by(EcgRecording.sequence.desc()).limit(1).scalar_subquery() == "flagged")),
        "approved_referrals": _count(db, shown.where(Screening.id.in_(select(Referral.screening_id)))),
        "results_returned": _count(db, shown.where(Screening.status == "result_returned")),
    }


@router.get("/dashboards/echo", tags=["Dashboards"])
def echo_dashboard(user: Echo, db: Db):
    ids = echo_ids(db, user)
    for echo_id in ids:
        ensure_slots(db, db.get(EchoFacility, echo_id))
    db.commit()
    start, end = datetime.combine(today(), time.min), datetime.combine(today(), time.max)
    appts = select(Appointment.id).join(AppointmentSlot).where(AppointmentSlot.echo_facility_id.in_(ids))
    refs = select(Referral.id).where(Referral.echo_facility_id.in_(ids))
    week_slots = select(AppointmentSlot.id).where(
        AppointmentSlot.echo_facility_id.in_(ids), AppointmentSlot.is_blocked.is_(False), AppointmentSlot.starts_at.between(now(), end + timedelta(days=7)),
        ~AppointmentSlot.appointments.any(Appointment.status.in_(["booked", "completed", "missed"])))
    return {
        "today": _count(db, appts.where(AppointmentSlot.starts_at.between(start, end), Appointment.status.in_(["booked", "completed", "missed"]))),
        "open_slots_7_days": _count(db, week_slots),
        "pending": _count(db, refs.where(Referral.status == "booked")),
        "awaiting_booking": _count(db, refs.where(Referral.status == "awaiting_booking")),
        "completed": _count(db, select(EchoResult.id).join(Referral).where(Referral.echo_facility_id.in_(ids), EchoResult.status == "final")),
        "missed": _count(db, refs.where(Referral.status == "missed")),
        "by_priority": {p: _count(db, refs.where(Referral.priority == p, Referral.status.in_(["awaiting_booking", "booked", "missed"]))) for p in ("P1", "P2", "P3")},
    }


# ---- notifications ---------------------------------------------------------------
def _note(n: Notification) -> dict:
    return {"id": n.id, "kind": n.kind, "severity": n.severity, "title": n.title, "body": n.body, "link": n.link,
            "read_at": n.read_at, "created_at": n.created_at}


@router.get("/notifications", tags=["Notifications"])
def list_notifications(user: AnyUser, db: Db, unread_only: bool = False, page: PageNo = 1, page_size: PageSize = 20):
    query = select(Notification).where(Notification.user_id == user.id)
    if unread_only:
        query = query.where(Notification.read_at.is_(None))
    return paginate(db, query.order_by(Notification.created_at.desc(), Notification.id), page, page_size, _note)


@router.get("/notifications/unread-count", tags=["Notifications"])
def unread_count(user: AnyUser, db: Db):
    mine = select(Notification.id).where(Notification.user_id == user.id, Notification.read_at.is_(None))
    return {"unread": _count(db, mine), "urgent": _count(db, mine.where(Notification.severity == "urgent"))}


@router.post("/notifications/read-all", tags=["Notifications"])
def read_all(user: AnyUser, db: Db):
    db.execute(update(Notification).where(Notification.user_id == user.id, Notification.read_at.is_(None)).values(read_at=now()))
    db.commit()
    return {"ok": True}


@router.post("/notifications/{notification_id}/read", tags=["Notifications"])
def read_one(notification_id: str, user: AnyUser, db: Db):
    note = db.get(Notification, notification_id)
    if not note or note.user_id != user.id:
        raise NotFound("Notification not found.")
    note.read_at = note.read_at or now()
    db.commit()
    return _note(note)


# ---- guideline assistant ------------------------------------------------------------
@router.get("/guidelines/documents", tags=["Guideline retrieval"])
def documents(user: AnyUser, db: Db):
    query = select(GuidelineDocument).order_by(GuidelineDocument.title)
    if user.role_code != "programme_officer":
        query = query.where(GuidelineDocument.is_verified.is_(True))
    return {"items": [{"id": d.id, "title": d.title, "publisher": d.publisher, "source_url": d.source_url, "kind": d.kind,
                       "is_verified": d.is_verified, "page_count": d.page_count} for d in db.scalars(query).all()]}


@router.post("/guidelines/search", tags=["Guideline retrieval"])
def search_guidelines(body: SearchIn, _: Doctor, db: Db):
    return guidelines.search(db, body.query)


@router.post("/guidelines/draft-referral-note", tags=["Guideline retrieval"])
def draft_note(body: DraftNoteIn, _: Doctor):
    return {"draft": guidelines.draft_referral_note(body.model_dump())}


# ---- offline sync -------------------------------------------------------------------
@router.post("/sync/batch", tags=["Offline synchronisation"])
def sync_batch(body: SyncBatchIn, user: AnyUser, db: Db):
    return {"items": sync_service.sync(db, body.items, user), "synced_at": now()}


@router.get("/sync/records", tags=["Offline synchronisation"])
def sync_records(user: AnyUser, db: Db):
    query = select(SyncRecord).order_by(SyncRecord.created_at.desc()).limit(50)
    if user.role_code != "programme_officer":
        query = query.where(SyncRecord.user_id == user.id)
    return {"items": [{"id": r.id, "kind": r.kind, "status": r.status, "message": r.message, "recorded_at": r.recorded_at,
                       "created_at": r.created_at} for r in db.scalars(query).all()]}

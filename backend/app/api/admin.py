"""Programme Officer APIs. Nothing here returns an identifiable patient record."""
import csv
import io
from datetime import date, datetime, time
from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, Query, Response, UploadFile
from sqlalchemy import func, select

from app.api.deps import Admin, AnyUser, Db, PageNo, PageSize, paginate
from app.core.clock import now
from app.core.config import DISCLAIMER, get_settings
from app.core.errors import AppError, Conflict, Invalid, NotFound
from app.models import (
    AuditLog, CapacityPolicy, CapacitySnapshot, District, EchoFacility, Facility, FacilityAssignment, FacilityEchoLink, GuidelineDocument,
    Role, Screening, User,
)
from app.schemas.inputs import (
    AiSwitchIn, CostIn, EchoLinksIn, EchoServiceIn, FacilityIn, FacilityUpdateIn, PolicyIn, SimulationIn, UserIn, UserUpdateIn,
)
from app.schemas.serializers import facility_out, journey_out, user_out
from app.security.auth import hash_password
from app.security.roles import DOCTOR, NURSE, ROLE_FACILITY_TYPES
from app.services.capacity import costs, engine, simulator
from app.services.capacity.slots import rebuild_future_slots
from app.services.ecg.adapters import get_adapter
from app.services.governance import analytics, monitoring
from app.services.governance.audit import audit
from app.services.guidelines import service as guidelines
from app.services.integrations.adapters import ADAPTERS
from app.services.notifications.service import notify, staff
from app.services.screening.workflow import STATUSES

router = APIRouter()

Gender = Annotated[str | None, Query(pattern="^(female|male|other)$")]


def filters(date_from: date | None = None, date_to: date | None = None, district_id: str | None = None, phc_id: str | None = None,
            chc_id: str | None = None, echo_facility_id: str | None = None, age_group: str | None = None, gender: Gender = None) -> analytics.Filters:
    if date_from and date_to and date_from > date_to:
        raise Invalid("The start date must be before the end date.")
    return analytics.Filters(date_from, date_to, district_id, phc_id, chc_id, echo_facility_id, age_group, gender)


FilterParams = Annotated[analytics.Filters, Depends(filters)]


# ---- analytics ------------------------------------------------------------------
@router.get("/analytics/overview", tags=["Programme analytics"])
def overview(_: Admin, db: Db, f: FilterParams):
    return analytics.overview(db, f)


@router.get("/analytics/screening", tags=["Programme analytics"])
def screening(_: Admin, db: Db, f: FilterParams):
    return analytics.screening_analytics(db, f)


@router.get("/analytics/referrals", tags=["Programme analytics"])
def referrals(_: Admin, db: Db, f: FilterParams):
    return analytics.referral_performance(db, f)


REPORT_COLUMNS = ["screened", "flagged", "referrals", "echo_completed", "confirmed_low_ef", "treatment_started", "missed"]


@router.get("/reports/{kind}.csv", tags=["Programme analytics"])
def report(kind: str, user: Admin, db: Db, f: FilterParams):
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow([DISCLAIMER])
    if kind == "screening-by-phc":
        writer.writerow(["PHC", *REPORT_COLUMNS])
        for row in analytics.screening_analytics(db, f)["by_phc"]:
            writer.writerow([_cell(row["name"]), *(row[c] for c in REPORT_COLUMNS)])
    elif kind == "screening-by-district":
        writer.writerow(["District", *REPORT_COLUMNS])
        for row in analytics.overview(db, f)["districts"]:
            writer.writerow([_cell(row["district"]), *(row[c] for c in REPORT_COLUMNS)])
    elif kind == "referral-performance":
        data = analytics.referral_performance(db, f)["by_priority"]
        writer.writerow(list(data[0]))
        for row in data:
            writer.writerow(["" if v is None else v for v in row.values()])
    elif kind == "capacity":
        data = [engine.echo_status(db, e) for e in db.scalars(select(EchoFacility)).all()]
        columns = ["name", "district", "total_slots", "booked_slots", "remaining_slots", "backlog", "allowance_per_phc", "shortage", "committed_utilisation"]
        writer.writerow(columns)
        for row in data:
            writer.writerow([_cell(row[c]) for c in columns])
    else:
        raise NotFound("Report not found.")
    audit(db, user, "report.exported", "report", kind)
    db.commit()
    return Response("\ufeff" + buffer.getvalue(), media_type="text/csv", headers={"Content-Disposition": f'attachment; filename="{kind}.csv"'})


def _cell(value):
    """Stops spreadsheet programs from running a facility name as a formula."""
    return f"'{value}" if isinstance(value, str) and value[:1] in "=+-@\t" else value


# ---- capacity -------------------------------------------------------------------
@router.get("/capacity", tags=["Capacity management"])
def capacity(_: Admin, db: Db):
    rows = []
    for echo in db.scalars(select(EchoFacility)).all():
        rows.append(engine.echo_status(db, echo))
    db.commit()
    rows.sort(key=lambda r: (r["district"], r["name"]))
    names = {r["echo_facility_id"]: r["name"] for r in rows}
    history = db.scalars(select(CapacitySnapshot).order_by(CapacitySnapshot.snapshot_date.desc()).limit(60)).all()
    return {
        "facilities": rows, "districts": engine.district_status(rows), "policy": _policy(engine.policy_for(db, None)),
        "overrides": [{**_policy(p), "echo_facility_id": p.echo_facility_id, "name": names.get(p.echo_facility_id)}
                      for p in db.scalars(select(CapacityPolicy).where(CapacityPolicy.echo_facility_id.is_not(None))).all()],
        "snapshots": [{"date": s.snapshot_date, "name": names.get(s.echo_facility_id), "utilisation": s.utilisation,
                       "booked": s.booked_slots, "total": s.total_slots, "allowance": s.allowance_per_phc} for s in history],
    }


def _policy(p: CapacityPolicy) -> dict:
    return {k: getattr(p, k) for k in PolicyIn.model_fields}


@router.put("/capacity/policy", tags=["Capacity management"])
def set_policy(body: PolicyIn, user: Admin, db: Db, echo_facility_id: str | None = None):
    if echo_facility_id:
        if not db.get(EchoFacility, echo_facility_id):
            raise NotFound("Echo facility not found.")
        policy = db.scalar(select(CapacityPolicy).where(CapacityPolicy.echo_facility_id == echo_facility_id)) or CapacityPolicy(echo_facility_id=echo_facility_id)
        db.add(policy)
    else:
        policy = engine.policy_for(db, None)
    for key, value in body.model_dump().items():
        setattr(policy, key, value)
    db.flush()
    audit(db, user, "capacity.policy_changed", "capacity_policy", policy.id, **body.model_dump())
    db.commit()
    return _policy(policy)


@router.delete("/capacity/policy/{echo_facility_id}", tags=["Capacity management"])
def remove_override(echo_facility_id: str, user: Admin, db: Db):
    policy = db.scalar(select(CapacityPolicy).where(CapacityPolicy.echo_facility_id == echo_facility_id))
    if not policy:
        raise NotFound("No facility policy found.")
    db.delete(policy)
    audit(db, user, "capacity.policy_removed", "capacity_policy", policy.id)
    db.commit()
    return {"ok": True}


@router.get("/capacity/simulator/baseline", tags=["Capacity management"])
def baseline(_: Admin):
    return {"inputs": simulator.BASELINE, "result": simulator.simulate(**simulator.BASELINE)}


@router.post("/capacity/simulator", tags=["Capacity management"])
def run_simulation(body: SimulationIn, _: Admin):
    return simulator.simulate(**body.model_dump())


@router.get("/costs", tags=["Programme analytics"])
def cost_defaults(_: Admin):
    return {"stages": costs.STAGES, "defaults": costs.DEFAULTS, "result": costs.calculate(costs.DEFAULTS)}


@router.post("/costs/calculate", tags=["Programme analytics"])
def cost_calculation(body: CostIn, _: Admin):
    return costs.calculate(body.model_dump())


# ---- AI oversight ------------------------------------------------------------------
@router.get("/monitoring", tags=["AI monitoring"])
def ai_monitoring(_: Admin, db: Db):
    info = get_adapter().info()
    sites = db.scalars(select(Facility).where(Facility.type == "PHC").order_by(Facility.name)).all()
    return {
        **monitoring.dashboard(db), "alerts": monitoring.alerts(db),
        "model": {"name": info.name, "version": info.version, "is_demo": info.is_demo, "available": info.available,
                  "input_shape": info.input_shape, "threshold": info.threshold, "notes": info.notes},
        "sites": [{"id": s.id, "name": s.name, "district": s.district.name, "ai_enabled": s.ai_enabled,
                   "ai_pause_reason": s.ai_pause_reason, "ai_changed_at": s.ai_changed_at} for s in sites],
    }


@router.post("/facilities/{facility_id}/ai", tags=["AI monitoring"])
def switch_ai(facility_id: str, body: AiSwitchIn, user: Admin, db: Db):
    facility = _facility(db, facility_id)
    if facility.type != "PHC":
        raise Invalid("AI screening runs only at PHCs.")
    if facility.ai_enabled == body.enabled:
        raise Conflict("AI screening is already " + ("on." if body.enabled else "paused."))
    facility.ai_enabled, facility.ai_changed_at = body.enabled, now()
    facility.ai_pause_reason = None if body.enabled else body.reason
    title = "AI screening resumed" if body.enabled else "AI screening paused"
    notify(db, [*staff(db, NURSE, facility.id), *staff(db, DOCTOR, facility.id)], "ai_switch", title,
           f"{body.reason} Clinical care and doctor referrals continue as normal.", None, "info" if body.enabled else "warning")
    audit(db, user, "ai.resumed" if body.enabled else "ai.paused", "facility", facility.id, facility=facility.name, reason=body.reason)
    db.commit()
    return facility_out(facility)


# ---- facilities ----------------------------------------------------------------------
@router.get("/districts", tags=["Facility management"])
def districts(_: Admin, db: Db):
    counts = {}
    for district_id, kind, n in db.execute(select(Facility.district_id, Facility.type, func.count()).group_by(Facility.district_id, Facility.type)).all():
        counts.setdefault(district_id, {})[kind] = n
    return {"items": [{"id": d.id, "name": d.name, "code": d.code, "phcs": counts.get(d.id, {}).get("PHC", 0),
                       "chcs": counts.get(d.id, {}).get("CHC", 0), "hospitals": counts.get(d.id, {}).get("DH", 0)}
                      for d in db.scalars(select(District).order_by(District.name)).all()]}


@router.get("/facilities", tags=["Facility management"])
def facilities(_: Admin, db: Db, type: Annotated[list[str] | None, Query()] = None, district_id: str | None = None):
    query = select(Facility).order_by(Facility.name)
    if type:
        query = query.where(Facility.type.in_(type))
    if district_id:
        query = query.where(Facility.district_id == district_id)
    return {"items": [facility_out(f) for f in db.scalars(query).unique()]}


def _facility(db, facility_id: str) -> Facility:
    facility = db.get(Facility, facility_id)
    if not facility:
        raise NotFound("Facility not found.")
    return facility


def _check_hours(opens: str, closes: str) -> None:
    if opens >= closes:
        raise Invalid("Closing time must be after opening time.")


@router.post("/facilities", status_code=201, tags=["Facility management"])
def add_facility(body: FacilityIn, user: Admin, db: Db):
    if not db.get(District, body.district_id):
        raise NotFound("District not found.")
    _check_hours(body.opens_at, body.closes_at)
    if db.scalar(select(Facility.id).where((Facility.name == body.name) | (Facility.code == body.code))):
        raise Conflict("A facility with this name or code already exists.")
    facility = Facility(**body.model_dump())
    db.add(facility)
    db.flush()
    audit(db, user, "facility.created", "facility", facility.id, name=facility.name, type=facility.type)
    db.commit()
    db.refresh(facility)
    return facility_out(facility)


@router.patch("/facilities/{facility_id}", tags=["Facility management"])
def edit_facility(facility_id: str, body: FacilityUpdateIn, user: Admin, db: Db):
    facility = _facility(db, facility_id)
    changes = body.model_dump(exclude_unset=True)
    if any(changes.get(k, "") is None for k in ("name", "opens_at", "closes_at", "is_active", "ecg_working")):
        raise Invalid("This field cannot be empty.")
    _check_hours(changes.get("opens_at", facility.opens_at), changes.get("closes_at", facility.closes_at))
    hours_changed = any(k in changes and changes[k] != getattr(facility, k) for k in ("opens_at", "closes_at"))
    for key, value in changes.items():
        setattr(facility, key, value)
    db.flush()
    if facility.echo and hours_changed:
        rebuild_future_slots(db, facility.echo)
    audit(db, user, "facility.updated", "facility", facility.id, fields=sorted(changes))
    db.commit()
    return facility_out(facility)


@router.put("/facilities/{facility_id}/echo-service", tags=["Facility management"])
def set_echo_service(facility_id: str, body: EchoServiceIn, user: Admin, db: Db):
    facility = _facility(db, facility_id)
    if facility.type == "PHC":
        raise Invalid("Echo services belong to CHCs and district hospitals.")
    echo = facility.echo or EchoFacility(facility_id=facility.id)
    rebuild = echo.id is None or (echo.daily_slots, echo.slot_minutes) != (body.daily_slots, body.slot_minutes)
    for key, value in body.model_dump().items():
        setattr(echo, key, value)
    db.add(echo)
    db.flush()
    db.refresh(echo)
    if rebuild:
        rebuild_future_slots(db, echo)
    audit(db, user, "echo_service.updated", "facility", facility.id, **body.model_dump())
    engine.review_capacity(db, echo)
    db.commit()
    db.expire_all()
    return facility_out(_facility(db, facility_id))


@router.put("/facilities/{facility_id}/echo-links", tags=["Facility management"])
def set_links(facility_id: str, body: EchoLinksIn, user: Admin, db: Db):
    facility = _facility(db, facility_id)
    if facility.type != "PHC":
        raise Invalid("Only PHCs are linked to Echo facilities.")
    if len(set(body.echo_facility_ids)) != len(body.echo_facility_ids):
        raise Invalid("Each Echo facility can be linked once.")
    for echo_id in body.echo_facility_ids:
        if not db.get(EchoFacility, echo_id):
            raise NotFound("Echo facility not found.")
    facility.echo_links.clear()
    db.flush()
    for rank, echo_id in enumerate(body.echo_facility_ids, 1):
        facility.echo_links.append(FacilityEchoLink(phc_id=facility.id, echo_facility_id=echo_id, rank=rank))
    audit(db, user, "facility.links_updated", "facility", facility.id, count=len(body.echo_facility_ids))
    db.commit()
    db.expire_all()
    return facility_out(_facility(db, facility_id))


# ---- users -----------------------------------------------------------------------------
@router.get("/users", tags=["User management"])
def users(_: Admin, db: Db, role: str | None = None, q: str = "", page: PageNo = 1, page_size: PageSize = 20):
    query = select(User).order_by(User.role_code, User.name)
    if role:
        query = query.where(User.role_code == role)
    if q.strip():
        like = f"%{q.strip()}%"
        query = query.where(User.name.ilike(like) | User.email.ilike(like) | User.staff_id.ilike(like))
    return paginate(db, query, page, page_size, user_out)


def _assign(db, user: User, facility_ids: list[str]) -> None:
    allowed = ROLE_FACILITY_TYPES[user.role_code]
    if allowed is None and facility_ids:
        raise Invalid("Programme Officers work across all facilities and are not assigned to one.")
    if allowed and not facility_ids:
        raise Invalid("Assign at least one facility for this role.")
    for facility_id in facility_ids:
        if _facility(db, facility_id).type not in allowed:
            raise Invalid(f"This role can only be assigned to: {', '.join(sorted(allowed))}.")
    user.assignments.clear()
    db.flush()
    for facility_id in dict.fromkeys(facility_ids):
        user.assignments.append(FacilityAssignment(user_id=user.id, facility_id=facility_id))


@router.post("/users", status_code=201, tags=["User management"])
def add_user(body: UserIn, admin: Admin, db: Db):
    if db.scalar(select(User.id).where((func.lower(User.email) == body.email) | (User.staff_id == body.staff_id))):
        raise Conflict("An account with this email or staff ID already exists.")
    user = User(name=body.name, email=body.email, staff_id=body.staff_id, phone=body.phone, role_code=body.role, password_hash=hash_password(body.password))
    db.add(user)
    db.flush()
    _assign(db, user, body.facility_ids)
    audit(db, admin, "user.created", "user", user.id, role=body.role)
    db.commit()
    db.expire_all()
    return user_out(db.get(User, user.id))


@router.patch("/users/{user_id}", tags=["User management"])
def edit_user(user_id: str, body: UserUpdateIn, admin: Admin, db: Db):
    user = db.get(User, user_id)
    if not user:
        raise NotFound("User not found.")
    if user.id == admin.id and body.is_active is False:
        raise Invalid("You cannot deactivate your own account.")
    changes = body.model_dump(exclude_unset=True)
    for key in ("name", "phone", "is_active"):
        if key in changes and (changes[key] is not None or key == "phone"):
            setattr(user, key, changes[key])
    if body.facility_ids is not None:
        _assign(db, user, body.facility_ids)
    audit(db, admin, "user.updated", "user", user.id, fields=sorted(changes))
    db.commit()
    db.expire_all()
    return user_out(db.get(User, user_id))


@router.get("/roles", tags=["User management"])
def roles(_: Admin, db: Db):
    return {"items": [{"code": r.code, "name": r.name, "facility_types": sorted(ROLE_FACILITY_TYPES[r.code] or [])} for r in db.scalars(select(Role)).all()]}


# ---- audit, guidelines, integrations -------------------------------------------------------
@router.get("/audit-logs", tags=["Audit logs"])
def audit_logs(_: Admin, db: Db, action: str = "", role: str | None = None, date_from: date | None = None, date_to: date | None = None,
               page: PageNo = 1, page_size: PageSize = 50):
    query = select(AuditLog).order_by(AuditLog.created_at.desc(), AuditLog.id)
    if action.strip():
        query = query.where(AuditLog.action.ilike(f"%{action.strip()}%"))
    if role:
        query = query.where(AuditLog.role == role)
    if date_from:
        query = query.where(AuditLog.created_at >= datetime.combine(date_from, time.min))
    if date_to:
        query = query.where(AuditLog.created_at <= datetime.combine(date_to, time.max))
    return paginate(db, query, page, page_size, lambda a: {
        "id": a.id, "created_at": a.created_at, "actor": a.actor, "role": a.role, "action": a.action, "entity": a.entity,
        "entity_id": a.entity_id, "detail": a.detail})


@router.post("/guidelines/documents", status_code=201, tags=["Guideline retrieval"])
def add_document(user: Admin, db: Db, file: Annotated[UploadFile, File()], title: Annotated[str, Form(min_length=3, max_length=200)],
                 publisher: Annotated[str, Form(min_length=2, max_length=160)], source_url: Annotated[str, Form(pattern=r"^https?://\S+$", max_length=400)],
                 confirm_official: Annotated[bool, Form()] = False):
    if not confirm_official:
        raise Invalid("Confirm that this is an official published guideline.")
    if db.scalar(select(GuidelineDocument.id).where(GuidelineDocument.title == title.strip())):
        raise Conflict("A document with this title already exists.")
    limit = 25 * 1024 * 1024
    content = file.file.read(limit + 1)
    if len(content) > limit:
        raise AppError("The file is larger than 25 MB.", code="file_too_large", status=413)
    pages = guidelines.extract_pages(file.filename or "", content)
    document = GuidelineDocument(title=title.strip(), publisher=publisher.strip(), source_url=source_url, kind="clinical_guideline", is_verified=True,
                                 page_count=pages[-1][0], added_by=user.id)
    for number, text in pages:
        document.passages.extend(guidelines.split_passages(number, text))
    db.add(document)
    db.flush()
    audit(db, user, "guideline.added", "guideline_document", document.id, title=document.title)
    db.commit()
    return {"id": document.id, "title": document.title, "page_count": document.page_count, "passages": len(document.passages)}


@router.delete("/guidelines/documents/{document_id}", tags=["Guideline retrieval"])
def remove_document(document_id: str, user: Admin, db: Db):
    document = db.get(GuidelineDocument, document_id)
    if not document:
        raise NotFound("Document not found.")
    audit(db, user, "guideline.removed", "guideline_document", document.id, title=document.title)
    db.delete(document)
    db.commit()
    return {"ok": True}


@router.get("/journeys", tags=["Analytics"])
def list_journeys(_: Admin, db: Db, q: str = "", facility_id: str | None = None, page: PageNo = 1, page_size: PageSize = 20):
    """Screenings by ID only. No name, age, contact detail or clinical finding."""
    query = select(Screening).order_by(Screening.created_at.desc(), Screening.code.desc())
    if q.strip():
        query = query.where(Screening.code.ilike(f"%{q.strip()}%"))
    if facility_id:
        query = query.where(Screening.facility_id == facility_id)
    return paginate(db, query, page, page_size, lambda s: {
        "id": s.id, "code": s.code, "facility": s.facility.name, "status": s.status, "status_label": STATUSES[s.status], "created_at": s.created_at})


@router.get("/journeys/{screening_id}", tags=["Analytics"])
def journey(screening_id: str, user: Admin, db: Db):
    screening = db.get(Screening, screening_id)
    if not screening:
        raise NotFound("Screening record not found.")
    audit(db, user, "journey.opened", "screening", screening.id)
    db.commit()
    return journey_out(screening, user)


@router.get("/integrations", tags=["Integrations"])
def integrations(_: Admin):
    return {"notice": "Mock adapters only. No government system is connected.", "items": [a.status() for a in ADAPTERS]}


@router.post("/dev/reset-demo-data", tags=["Development"])
def reset(user: Admin):
    if not get_settings().demo_enabled:
        raise NotFound("Not found.")
    from seed.seed import reset_database

    reset_database()
    return {"ok": True}


@router.get("/meta", tags=["System"])
def signed_in_meta(_: AnyUser):
    return {"environment": get_settings().environment, "demo_enabled": get_settings().demo_enabled, "disclaimer": DISCLAIMER}

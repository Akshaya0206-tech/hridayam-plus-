"""Patients, consent, screening, eligibility, emergencies, ECG and doctor review."""
from typing import Annotated, Literal

from fastapi import APIRouter, File, Query, Response, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import case, func, or_, select
from sqlalchemy.orm import selectinload

from app.api.deps import AnyUser, Clinical, Db, Doctor, Nurse, PageNo, PageSize, PhcClinical, paginate
from app.core.config import get_settings
from app.core.errors import AppError, Conflict, NotFound
from app.models import EcgInference, EcgRecording, EmergencyEscalation, Facility, Patient, PatientIdentity, Referral, Screening
from app.schemas.inputs import (
    AssessmentIn, DemoEcgIn, IdentityIn, OptionalReasonIn, RedFlagIn, ResolveEmergencyIn, ReviewIn, ScreeningIn, SubmitIn, TreatmentIn,
)
from app.schemas.serializers import ecg_out, emergency_out, journey_out, patient_out, public_rules, screening_out, screening_row
from app.security.access import assigned_to, get_patient, get_screening, scope_screenings
from app.security.roles import DOCTOR
from app.services.capacity.engine import phc_allowance
from app.services.ecg import service as ecg_service
from app.services.ecg.adapters import get_adapter, load_fixtures
from app.services.ecg.formats import parse
from app.services.governance.audit import audit
from app.services.notifications.service import staff
from app.services.referrals import results, review
from app.services.screening import intake, workflow
from app.services.screening.worklist import worklist

router = APIRouter()


@router.get("/config/clinical-rules", tags=["Screening"])
def clinical_config(_: AnyUser):
    return {**public_rules(), "statuses": workflow.STATUSES}


# ---- patients ----------------------------------------------------------------
@router.get("/patients", tags=["Patients"])
def list_patients(user: Clinical, db: Db, q: str = "", page: PageNo = 1, page_size: PageSize = 20):
    query = select(Patient).outerjoin(PatientIdentity).options(selectinload(Patient.identity)).order_by(Patient.code.desc())
    query = query.where(Patient.id.in_(scope_screenings(select(Screening.patient_id), db, user)))
    if q.strip():
        like = f"%{q.strip()}%"
        query = query.where(or_(
            PatientIdentity.full_name.ilike(like), Patient.code.ilike(like), PatientIdentity.phone.like(like),
            Patient.id.in_(select(Screening.patient_id).where(Screening.code.ilike(like))),
        ))
    result = paginate(db, query, page, page_size, patient_out)
    ids = [p["id"] for p in result["items"]]
    latest: dict[str, Screening] = {}
    for s in db.scalars(scope_screenings(select(Screening).where(Screening.patient_id.in_(ids)), db, user).order_by(Screening.created_at)).all():
        latest[s.patient_id] = s
    for p in result["items"]:
        p["latest_screening"] = screening_row(latest[p["id"]], user) if p["id"] in latest else None
    return result


@router.get("/patients/{patient_id}", tags=["Patients"])
def patient_record(patient_id: str, user: Clinical, db: Db):
    patient = get_patient(db, user, patient_id)
    rows = db.scalars(scope_screenings(select(Screening).where(Screening.patient_id == patient.id), db, user).order_by(Screening.created_at.desc())).all()
    audit(db, user, "patient.opened", "patient", patient.id)
    db.commit()
    return {**patient_out(patient), "screenings": [screening_row(s, user) for s in rows], "journeys": [journey_out(s, user) for s in rows]}


@router.put("/patients/{patient_id}/identity", tags=["Patients"])
def set_identity(patient_id: str, body: IdentityIn, user: Nurse, db: Db):
    patient = get_patient(db, user, patient_id)
    if patient.identity:
        for key, value in body.model_dump().items():
            setattr(patient.identity, key, value)
    else:
        patient.identity = PatientIdentity(**body.model_dump())
    audit(db, user, "patient.identity_updated", "patient", patient.id)
    db.commit()
    return patient_out(patient)


# ---- screening ---------------------------------------------------------------
@router.post("/screenings", status_code=201, tags=["Consent", "Screening"])
def create_screening(body: ScreeningIn, user: Nurse, db: Db):
    if body.client_ref and (existing := db.scalar(select(Screening).where(Screening.client_ref == body.client_ref))):
        if existing.nurse_id != user.id:
            raise Conflict("This record was already submitted.")
        return screening_out(db, existing, user)
    screening = intake.create(db, body, user)
    db.commit()
    db.expire_all()
    return screening_out(db, screening, user)


@router.get("/screenings", tags=["Screening"])
def list_screenings(
    user: Clinical, db: Db, status: Annotated[list[str] | None, Query()] = None, q: str = "", outcome: str | None = None,
    page: PageNo = 1, page_size: PageSize = 20, oldest_first: bool = False, sent_to_me: bool = False,
    part: Literal["todo", "waiting", "finished"] | None = None,
):
    query = scope_screenings(select(Screening), db, user)
    if status:
        query = query.where(Screening.status.in_(status))
    if part:
        query = worklist(query, user.role_code, part)
    if sent_to_me and user.role_code == DOCTOR:
        query = query.where(assigned_to(user))
    if q.strip():
        like = f"%{q.strip()}%"
        query = query.where(or_(Screening.code.ilike(like), Screening.patient_id.in_(
            select(Patient.id).outerjoin(PatientIdentity).where(or_(PatientIdentity.full_name.ilike(like), Patient.code.ilike(like))))))
    if outcome and user.role_code != "nurse":
        query = query.where(Screening.id.in_(select(EcgRecording.screening_id).join(EcgInference).where(EcgInference.outcome == outcome)))
    order = Screening.created_at.asc() if oldest_first else Screening.created_at.desc()
    query = query.order_by(case((Screening.status == "emergency", 0), else_=1) if part == "todo" else order, order, Screening.code.desc()).options(
        selectinload(Screening.patient).selectinload(Patient.identity), selectinload(Screening.facility),
        selectinload(Screening.assigned_doctor),
        selectinload(Screening.ecgs).selectinload(EcgRecording.inference), selectinload(Screening.referral).selectinload(Referral.appointments),
    )
    return paginate(db, query, page, page_size, lambda s: screening_row(s, user))


@router.get("/screenings/allowance", tags=["Eligibility", "Capacity"])
def my_allowance(user: Nurse, db: Db, screening_id: str | None = None):
    facility = get_screening(db, user, screening_id).facility if screening_id else intake.nurse_facility(db, user)
    allowance = phc_allowance(db, facility)
    db.commit()  # keeps any slots generated while calculating
    return allowance


@router.get("/screenings/phcs", tags=["Screening"])
def phc_choices(_: Nurse, db: Db):
    """Active PHCs a nurse can register a visit at."""
    rows = db.scalars(select(Facility).where(Facility.type == "PHC", Facility.is_active.is_(True)).order_by(Facility.name)).all()
    return {"items": [{"id": f.id, "name": f.name, "district": f.district.name} for f in rows]}


@router.get("/screenings/{screening_id}", tags=["Screening"])
def screening_detail(screening_id: str, user: Clinical, db: Db):
    screening = get_screening(db, user, screening_id)
    audit(db, user, "screening.opened", "screening", screening.id)
    db.commit()
    return screening_out(db, screening, user)


def _done(db, screening_id: str, user):
    """Commit, then answer with the fresh record."""
    db.commit()
    db.expire_all()
    return screening_out(db, get_screening(db, user, screening_id), user)


@router.put("/screenings/{screening_id}/assessment", tags=["Screening"])
def save_assessment(screening_id: str, body: AssessmentIn, user: Nurse, db: Db):
    intake.save_assessment(db, get_screening(db, user, screening_id), body, user)
    return _done(db, screening_id, user)


@router.post("/screenings/{screening_id}/red-flags", tags=["Emergency escalation"])
def check_red_flags(screening_id: str, body: RedFlagIn, user: Nurse, db: Db):
    intake.red_flags(db, get_screening(db, user, screening_id), body.flags, body.notes, user)
    return _done(db, screening_id, user)


@router.post("/screenings/{screening_id}/eligibility", tags=["Eligibility"])
def assess_eligibility(screening_id: str, user: Nurse, db: Db):
    intake.run_eligibility(db, get_screening(db, user, screening_id), user)
    return _done(db, screening_id, user)


@router.get("/screenings/{screening_id}/doctors", tags=["Screening"])
def doctor_choices(screening_id: str, user: Nurse, db: Db):
    """Doctors at this PHC, with how many cases each has waiting."""
    screening = get_screening(db, user, screening_id)
    waiting = dict(db.execute(
        select(Screening.assigned_doctor_id, func.count()).where(
            Screening.facility_id == screening.facility_id, Screening.status == "awaiting_review").group_by(Screening.assigned_doctor_id)
    ).tuples().all())
    doctors = sorted(staff(db, DOCTOR, screening.facility_id), key=lambda d: d.name)
    return {"items": [{"id": d.id, "name": d.name, "waiting": waiting.get(d.id, 0)} for d in doctors]}


@router.post("/screenings/{screening_id}/submit", tags=["Screening"])
def submit(screening_id: str, body: SubmitIn, user: Nurse, db: Db):
    intake.submit(db, get_screening(db, user, screening_id), user, body.doctor_id)
    return _done(db, screening_id, user)


@router.post("/screenings/{screening_id}/withdraw", tags=["Consent"])
def withdraw(screening_id: str, body: OptionalReasonIn, user: PhcClinical, db: Db):
    review.withdraw(db, get_screening(db, user, screening_id), user, body.reason)
    return _done(db, screening_id, user)


# ---- ECG ---------------------------------------------------------------------
def _attach(db, screening: Screening, user, ecg, name: str, source: str):
    workflow.check(screening, "record_ecg", user)
    recording = ecg_service.add_recording(db, screening, user, ecg, name, source)
    workflow.advance(db, screening, "record_ecg", user, f"12 leads, {recording.duration_seconds:g} s, {recording.sampling_rate} Hz")
    workflow.add_event(db, screening, user, "ECG quality checked", "Usable signal" if recording.quality_status == "good" else "Poor signal")
    label = {"completed": "Demonstration AI screening completed", "unavailable": "Clinical model unavailable",
             "paused": "AI screening paused at this facility"}[recording.inference.status]
    if recording.inference.status == "completed" and not recording.inference.model_version.is_demo:
        label = "AI screening completed"
    workflow.add_event(db, screening, user, label)
    audit(db, user, "ecg.recorded", "ecg_recording", recording.id, source=source, quality=recording.quality_status,
          inference=recording.inference.status)


@router.post("/screenings/{screening_id}/ecg", status_code=201, tags=["ECG upload", "ECG inference"])
def upload_ecg(screening_id: str, user: Nurse, db: Db, file: Annotated[UploadFile, File(description="CSV or JSON, 12 leads")]):
    screening = get_screening(db, user, screening_id)
    workflow.check(screening, "record_ecg", user)
    limit = get_settings().max_upload_mb * 1024 * 1024
    content = file.file.read(limit + 1)
    if len(content) > limit:
        raise AppError(f"The file is larger than {get_settings().max_upload_mb} MB.", code="file_too_large", status=413)
    _attach(db, screening, user, parse(file.filename or "", content), file.filename or "ecg", "upload")
    return _done(db, screening_id, user)


@router.post("/screenings/{screening_id}/ecg/demo", status_code=201, tags=["ECG upload", "ECG inference"])
def use_demo_ecg(screening_id: str, body: DemoEcgIn, user: Nurse, db: Db):
    if not get_settings().demo_enabled:
        raise NotFound("Not found.")
    screening = get_screening(db, user, screening_id)
    name, ecg = ecg_service.read_fixture(body.key)
    _attach(db, screening, user, ecg, name, "demo_fixture")
    return _done(db, screening_id, user)


@router.get("/ecg/fixtures", tags=["ECG upload"])
def fixtures(_: Clinical):
    if not get_settings().demo_enabled:
        return {"items": []}
    return {"items": [{"key": k, "label": f["label"], "file": f["file"]} for k, f in load_fixtures().items()]}


@router.get("/ecg/fixtures/{key}/file", tags=["ECG upload"])
def fixture_file(key: str, _: Clinical):
    fixture = load_fixtures().get(key)
    if not fixture or not get_settings().demo_enabled:
        raise NotFound("Demonstration ECG not found.")
    return FileResponse(fixture["path"], filename=fixture["file"], media_type="application/octet-stream")


@router.get("/ecg/model", tags=["ECG inference"])
def model_status(_: AnyUser):
    info = get_adapter().info()
    return {"name": info.name, "version": info.version, "adapter": info.adapter, "is_demo": info.is_demo, "available": info.available,
            "input_shape": info.input_shape, "threshold": info.threshold, "threshold_locked": True, "notes": info.notes}


@router.get("/ecg/recordings", tags=["ECG upload"])
def recordings(user: PhcClinical, db: Db, page: PageNo = 1, page_size: PageSize = 20, quality: str | None = None):
    query = select(EcgRecording).where(EcgRecording.screening_id.in_(scope_screenings(select(Screening.id), db, user)))
    if quality:
        query = query.where(EcgRecording.quality_status == quality)
    query = query.order_by(EcgRecording.created_at.desc()).options(selectinload(EcgRecording.screening), selectinload(EcgRecording.inference))
    return paginate(db, query, page, page_size, lambda e: {
        **ecg_out(e, user), "screening_id": e.screening_id, "screening_code": e.screening.code, "screening_status": e.screening.status})


@router.get("/ecg/recordings/{ecg_id}/waveform", tags=["ECG upload"])
def waveform(ecg_id: str, user: Clinical, db: Db, response: Response):
    recording = db.get(EcgRecording, ecg_id)
    if not recording:
        raise NotFound("ECG recording not found.")
    get_screening(db, user, recording.screening_id)
    response.headers["Cache-Control"] = "private, no-store"
    return ecg_service.load_waveform(recording)


# ---- doctor ------------------------------------------------------------------
@router.post("/screenings/{screening_id}/review", tags=["Doctor review"])
def doctor_review(screening_id: str, body: ReviewIn, user: Doctor, db: Db):
    review.review(db, get_screening(db, user, screening_id), user, **body.model_dump())
    return _done(db, screening_id, user)


@router.post("/screenings/{screening_id}/treatment", tags=["Doctor review"])
def treatment(screening_id: str, body: TreatmentIn, user: Doctor, db: Db):
    results.record_treatment(db, get_screening(db, user, screening_id), body, user)
    return _done(db, screening_id, user)


@router.post("/screenings/{screening_id}/close", tags=["Doctor review"])
def close(screening_id: str, body: OptionalReasonIn, user: Doctor, db: Db):
    results.close(db, get_screening(db, user, screening_id), user, body.reason)
    return _done(db, screening_id, user)


@router.get("/emergencies", tags=["Emergency escalation"])
def emergencies(user: PhcClinical, db: Db, status: str | None = None):
    query = select(EmergencyEscalation).where(EmergencyEscalation.screening_id.in_(scope_screenings(select(Screening.id), db, user)))
    if status:
        query = query.where(EmergencyEscalation.status == status)
    rows = db.scalars(query.order_by(EmergencyEscalation.status, EmergencyEscalation.created_at.desc()).limit(100)).all()
    return {"items": [emergency_out(e, True) for e in rows]}


@router.post("/screenings/{screening_id}/emergency/resolve", tags=["Emergency escalation"])
def resolve_emergency(screening_id: str, body: ResolveEmergencyIn, user: Doctor, db: Db):
    review.resolve_emergency(db, get_screening(db, user, screening_id), user, body.outcome, body.action_taken)
    return _done(db, screening_id, user)

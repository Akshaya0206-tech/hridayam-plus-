"""Consent, registration, assessment, red flags and eligibility."""
from sqlalchemy.orm import Session

from app.core.clock import now
from app.core.errors import Forbidden, Invalid, WorkflowError
from app.core.rules import clinical_rules, label_for
from app.models import (
    ConsentRecord, EmergencyEscalation, Facility, MedicalHistory, Patient, PatientIdentity, Screening, SymptomAssessment, User,
)
from app.schemas.inputs import AssessmentIn, ScreeningIn
from app.security.access import get_patient
from app.security.roles import DOCTOR
from app.services.capacity.engine import phc_allowance
from app.services.codes import next_code
from app.services.governance.audit import audit
from app.services.governance.monitoring import evaluate, selected_for_audit
from app.services.notifications.service import notify, staff
from app.services.screening import eligibility, workflow

ASSESSABLE = {"draft", "ineligible"}


def nurse_facility(db: Session, user: User) -> Facility:
    if not user.facility_ids:
        raise Forbidden("Your account is not assigned to a PHC. Ask the Programme Officer.")
    facility = db.get(Facility, user.facility_ids[0])
    if not facility.is_active:
        raise Forbidden("This PHC is not active.")
    return facility


def visit_facility(db: Session, user: User, facility_id: str | None) -> Facility:
    """The PHC chosen for this visit, or the nurse's own."""
    if not facility_id or facility_id in user.facility_ids[:1]:
        return nurse_facility(db, user)
    facility = db.get(Facility, facility_id)
    if not facility or facility.type != "PHC" or not facility.is_active:
        raise Invalid("Choose an active PHC from the list.")
    return facility


def create(db: Session, data: ScreeningIn, user: User) -> Screening:
    # Both gates come before anything is written.
    if not data.consent.given:
        raise Invalid("Patient consent is required before any screening data is saved.", code="consent_required")
    minimum = clinical_rules()["minimum_age"]
    if data.age < minimum:
        raise Invalid(f"Patients under {minimum} are not eligible for the AI screening pathway. Continue normal clinical care.",
                      code="under_age")
    facility = visit_facility(db, user, data.facility_id)
    if data.patient_id:
        patient = get_patient(db, user, data.patient_id)
        if data.gender != patient.gender:
            raise Invalid("The gender does not match the existing patient record. Check that this is the right patient.")
        patient.age = data.age
        if data.identity and patient.identity is None:
            patient.identity = PatientIdentity(**data.identity.model_dump())
    else:
        patient = Patient(code=next_code(db, Patient, "PT"), age=data.age, gender=data.gender, facility_id=facility.id)
        if data.identity:
            patient.identity = PatientIdentity(**data.identity.model_dump())
        db.add(patient)
    db.flush()
    consent = ConsentRecord(patient_id=patient.id, given=True, method=data.consent.method, recorded_by=user.id, recorded_at=now())
    db.add(consent)
    db.flush()
    screening = Screening(code=next_code(db, Screening, "HP"), patient_id=patient.id, facility_id=facility.id, nurse_id=user.id,
                          consent_id=consent.id, age_at_screening=data.age, client_ref=data.client_ref, status="draft")
    db.add(screening)
    db.flush()
    workflow.add_event(db, screening, user, "Patient visit at PHC", facility.name)
    workflow.add_event(db, screening, user, "Consent recorded", f"{data.consent.method.capitalize()} consent")
    workflow.add_event(db, screening, user, "Screening record created")
    audit(db, user, "screening.created", "screening", screening.id, code=screening.code)
    return screening


def save_assessment(db: Session, screening: Screening, data: AssessmentIn, user: User) -> None:
    if screening.status not in ASSESSABLE:
        raise WorkflowError("History and symptoms cannot be changed after eligibility is confirmed.")
    history = screening.history or MedicalHistory(screening_id=screening.id)
    history.conditions, history.notes, history.np_ncd_registered = data.conditions, data.history_notes, data.np_ncd_registered
    symptoms = screening.symptoms or SymptomAssessment(screening_id=screening.id)
    symptoms.symptoms, symptoms.other, symptoms.onset = data.symptoms, data.other_symptom or None, data.onset
    first = screening.symptoms is None
    screening.history, screening.symptoms = history, symptoms
    db.flush()
    if first:
        workflow.add_event(db, screening, user, "Symptoms and risk factors collected")
    audit(db, user, "screening.assessment_saved", "screening", screening.id)


def red_flags(db: Session, screening: Screening, flags: list[str], notes: str | None, user: User) -> None:
    if flags:
        workflow.advance(db, screening, "raise_emergency", user, "; ".join(label_for("red_flags", f) for f in flags))
        db.add(EmergencyEscalation(screening_id=screening.id, flags=flags, notes=notes, raised_by=user.id))
        notify(db, staff(db, DOCTOR, screening.facility_id), "emergency", f"URGENT: {screening.code} needs assessment now",
               "; ".join(label_for("red_flags", f) for f in flags), f"/doctor/emergencies?case={screening.id}", "urgent")
        audit(db, user, "emergency.raised", "screening", screening.id, flags=flags)
    else:
        if screening.status not in ASSESSABLE:
            raise WorkflowError("The red-flag check is already complete.")
        workflow.add_event(db, screening, user, "Emergency check completed", "No red flags")
        audit(db, user, "emergency.checked_clear", "screening", screening.id)
    screening.red_flags_checked_at = now()
    db.flush()


def run_eligibility(db: Session, screening: Screening, user: User) -> dict:
    if screening.status not in ASSESSABLE:
        raise WorkflowError("Eligibility has already been decided for this screening.")
    if screening.symptoms is None:
        raise WorkflowError("Record the medical history and symptoms first.")
    if screening.red_flags_checked_at is None:
        raise WorkflowError("Complete the emergency red-flag check first.")
    quota = phc_allowance(db, screening.facility)
    result = eligibility.assess(screening.age_at_screening, screening.history.conditions, screening.symptoms.keys, quota["remaining"])
    screening.eligibility, screening.category, screening.eligibility_at = result, result["category"], now()
    workflow.advance(db, screening, "mark_eligible" if result["eligible"] else "mark_ineligible", user, result["reason"])
    audit(db, user, "screening.eligibility", "screening", screening.id, code=result["code"])
    return result


def submit(db: Session, screening: Screening, user: User, doctor_id: str) -> None:
    workflow.check(screening, "submit", user)
    doctor = next((d for d in staff(db, DOCTOR, screening.facility_id) if d.id == doctor_id), None)
    if not doctor:
        raise Invalid(f"Choose a doctor who works at {screening.facility.name}.", code="doctor_not_available")
    workflow.advance(db, screening, "submit", user, f"Sent to {doctor.name}")
    screening.assigned_doctor_id = doctor.id
    screening.submitted_at = now()
    inference = screening.latest_ecg.inference
    if inference.outcome == "not_flagged":
        screening.audit_selected = selected_for_audit(screening.id)
    urgency = "warning" if inference.outcome == "flagged" else "info"
    notify(db, [doctor], "screening_submitted", f"Screening to review: {screening.code}",
           "Simulated AI result: possible low-EF pattern." if inference.outcome == "flagged" else "ECG and history are ready for review.",
           f"/doctor/review/{screening.id}", urgency)
    audit(db, user, "screening.submitted", "screening", screening.id, doctor_id=doctor.id)
    db.flush()
    evaluate(db)



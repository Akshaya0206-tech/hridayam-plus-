"""Echo results and what happens at the PHC afterwards."""
from datetime import date, timedelta

from sqlalchemy.orm import Session

from app.core.clock import now, today
from app.core.errors import Invalid, WorkflowError
from app.models import EchoResult, Referral, Screening, TreatmentRecord, User
from app.schemas.inputs import EchoResultIn, TreatmentIn
from app.services import follow_up
from app.services.governance.audit import audit
from app.services.governance.monitoring import evaluate
from app.services.notifications.service import doctors_for, notify, nurses_for
from app.services.screening import workflow


def save_draft(db: Session, referral: Referral, data: EchoResultIn, user: User) -> EchoResult:
    appointment = referral.current_appointment
    if referral.result and referral.result.status == "final":
        raise WorkflowError("This Echo result is final and cannot be changed.")
    if not appointment or appointment.status != "booked":
        raise WorkflowError("An Echo result needs a booked appointment.")
    if data.exam_date > today():
        raise Invalid("The examination date cannot be in the future.")
    if data.exam_date < referral.approved_at.date():
        raise Invalid("The examination date cannot be before the referral was approved.")
    result = referral.result or EchoResult(referral_id=referral.id)
    result.appointment_id, result.physician_id = appointment.id, user.id
    for key, value in data.model_dump().items():
        setattr(result, key, value)
    referral.result = result
    db.add(result)
    db.flush()
    audit(db, user, "echo_result.draft_saved", "referral", referral.id)
    return result


def finalise(db: Session, referral: Referral, user: User) -> EchoResult:
    result, screening = referral.result, referral.screening
    if not result:
        raise WorkflowError("Save the Echo result before finalising it.")
    if result.status == "final":
        raise WorkflowError("This Echo result is already final.")
    workflow.add_event(db, screening, user, "Echo examination completed", f"Examined on {result.exam_date:%d %b %Y}")
    workflow.advance(db, screening, "finalise_result", user, screening.facility.name)
    result.status, result.finalised_at, result.physician_id = "final", now(), user.id
    referral.current_appointment.status = "completed"
    referral.status = "completed"
    follow_up.on_result(db, referral)
    notify(db, doctors_for(db, screening), "echo_result", f"Echo result returned: {screening.code}",
           "Review the result and record the treatment plan or next action.", f"/doctor/review/{screening.id}", "warning")
    notify(db, nurses_for(db, screening), "echo_result", f"Echo completed: {screening.code}",
           "The result is with the Medical Officer.", f"/nurse/screenings/{screening.id}")
    audit(db, user, "echo_result.finalised", "referral", referral.id)
    db.flush()
    evaluate(db)
    return result


def record_treatment(db: Session, screening: Screening, data: TreatmentIn, doctor: User) -> TreatmentRecord:
    if data.next_review_date and data.next_review_date < today():
        raise Invalid("The next review date cannot be in the past.")
    workflow.advance(db, screening, "record_treatment", doctor,
                     "Treatment started" if data.treatment_started else "Next action recorded")
    record = TreatmentRecord(screening_id=screening.id, doctor_id=doctor.id, treatment_started=data.treatment_started,
                             plan=data.plan, next_review_date=data.next_review_date)
    db.add(record)
    if data.request_asha_follow_up:
        due: date = data.next_review_date or today() + timedelta(days=7)
        follow_up.on_treatment(db, screening, doctor, due)
    audit(db, doctor, "treatment.recorded", "screening", screening.id, started=data.treatment_started)
    db.flush()
    return record


def close(db: Session, screening: Screening, doctor: User, reason: str | None) -> None:
    if follow_up.has_open(db, screening):
        raise WorkflowError("The ASHA follow-up is still open. Close the journey after it is completed.")
    workflow.advance(db, screening, "close", doctor, reason)
    screening.closed_at, screening.closed_reason = now(), reason or "Journey complete"
    audit(db, doctor, "screening.closed", "screening", screening.id)

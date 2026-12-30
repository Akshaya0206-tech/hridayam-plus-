"""Medical Officer decisions. This is the only module that can create a referral."""
from sqlalchemy.orm import Session

from app.core.clock import now, today
from app.core.errors import Invalid
from app.models import DoctorReview, EmergencyEscalation, Referral, Screening, User
from app.security.roles import ECHO
from app.services import follow_up
from app.services.capacity.engine import primary_echo, review_capacity
from app.services.codes import next_code
from app.services.governance.audit import audit
from app.services.notifications.service import notify, nurses_for, staff
from app.services.referrals import priority as priority_rules
from app.services.screening import workflow

DECISIONS = {
    "approve_referral": "approve_referral",
    "normal_pathway": "no_referral",
    "repeat_ecg": "request_repeat_ecg",
    "urgent": "escalate_urgent",
}


def ai_outcome(screening: Screening) -> str | None:
    ecg = screening.latest_ecg
    return ecg.inference.outcome if ecg and ecg.inference else None


def is_override(outcome: str | None, decision: str, audit_selected: bool) -> bool:
    """A decision that goes against what the tool suggested. An audit Echo is not an override."""
    if outcome == "flagged":
        return decision == "normal_pathway"
    if outcome == "not_flagged":
        return decision == "approve_referral" and not audit_selected
    return False


def suggested_priority(screening: Screening) -> dict:
    return priority_rules.suggest(
        screening.history.conditions if screening.history else [], screening.symptoms.keys if screening.symptoms else []
    )


def review(db: Session, screening: Screening, doctor: User, *, decision: str, notes: str | None,
           override_reason: str | None, priority: str | None, priority_reason: str | None) -> DoctorReview:
    workflow.check(screening, DECISIONS[decision], doctor)
    outcome = ai_outcome(screening)
    screening.assigned_doctor_id = doctor.id  # whoever decides looks after the patient from here
    override = is_override(outcome, decision, screening.audit_selected)
    if override and len((override_reason or "").strip()) < 10:
        raise Invalid("Give a reason (at least 10 characters) for deciding against the AI suggestion.",
                      code="override_reason_required")
    if decision == "approve_referral" and not priority:
        raise Invalid("Choose a priority for the referral.")
    if decision == "approve_referral" and not primary_echo(screening.facility):
        raise Invalid("No Echo facility is linked to this PHC. Ask the Programme Officer to link one.", code="no_echo_facility")
    record = DoctorReview(screening_id=screening.id, doctor_id=doctor.id, decision=decision, ai_outcome=outcome,
                          is_override=override, override_reason=override_reason if override else None, notes=notes)
    db.add(record)
    detail = "Doctor override, reason recorded" if override else None
    if decision == "approve_referral":
        _create_referral(db, screening, doctor, priority, priority_reason, notes, detail)
    else:
        workflow.advance(db, screening, DECISIONS[decision], doctor, detail)
    if decision == "repeat_ecg":
        notify(db, nurses_for(db, screening), "repeat_ecg", f"Repeat ECG: {screening.code}",
               notes or "The Medical Officer asked for a new ECG recording.", f"/nurse/screenings/{screening.id}", "warning")
    if decision == "urgent":
        db.add(EmergencyEscalation(screening_id=screening.id, flags=["doctor_escalation"], notes=notes, raised_by=doctor.id))
        notify(db, [*nurses_for(db, screening), doctor], "emergency", f"Urgent assessment: {screening.code}",
               "The Medical Officer escalated this patient. Routine Echo scheduling is stopped.", None, "urgent")
    audit(db, doctor, f"review.{decision}", "screening", screening.id, ai_outcome=outcome, override=override)
    db.flush()
    return record


def _create_referral(db, screening, doctor, priority, priority_reason, notes, detail) -> Referral:
    echo, suggestion = primary_echo(screening.facility), suggested_priority(screening)
    audit_echo = screening.audit_selected and ai_outcome(screening) == "not_flagged"
    referral = Referral(
        code=next_code(db, Referral, "RF"), screening_id=screening.id, approved_by=doctor.id, approved_at=now(),
        echo_facility_id=echo.id, priority=priority, suggested_priority=suggestion["priority"],
        priority_reason=priority_reason or suggestion["reason"], notes=notes, is_audit=audit_echo,
        target_date=priority_rules.target_date(priority, today()),
    )
    db.add(referral)
    db.flush()
    db.expire(screening, ["referral"])
    text = f"{priority}, {referral.code}" + (" (quality audit Echo)" if audit_echo else "")
    workflow.advance(db, screening, "approve_referral", doctor, f"{text}. {detail}" if detail else text)
    notify(db, staff(db, ECHO, echo.facility_id), "referral_approved", f"New Echo referral: {screening.code} ({priority})",
           f"From {screening.facility.name}. Target date {referral.target_date:%d %b %Y}.", f"/echo/referrals/{referral.id}")
    notify(db, nurses_for(db, screening), "referral_approved", f"Referral approved: {screening.code}",
           "Book the Echo appointment before the patient leaves.", f"/nurse/screenings/{screening.id}")
    audit(db, doctor, "referral.approved", "referral", referral.id, code=referral.code, priority=priority,
          suggested_priority=suggestion["priority"], audit_echo=audit_echo)
    review_capacity(db, echo)
    return referral


def resolve_emergency(db: Session, screening: Screening, doctor: User, outcome: str, action_taken: str) -> None:
    if outcome == "resume":
        action = "resolve_emergency_review" if screening.submitted_at else "resolve_emergency_resume"
        workflow.advance(db, screening, action, doctor)
        if not screening.submitted_at:
            screening.red_flags_checked_at = None  # the red-flag check must be repeated
    else:
        workflow.advance(db, screening, "resolve_emergency_close", doctor)
        screening.closed_at, screening.closed_reason = now(), "Emergency managed by Medical Officer"
    for e in screening.emergencies:
        if e.status == "open":
            e.status, e.action_taken, e.resolved_by, e.resolved_at = "resolved", action_taken, doctor.id, now()
    notify(db, nurses_for(db, screening), "emergency_resolved", f"Emergency reviewed: {screening.code}",
           "Patient stable, screening can continue." if outcome == "resume" else "Managed by the Medical Officer.",
           f"/nurse/screenings/{screening.id}")
    audit(db, doctor, "emergency.resolved", "screening", screening.id, outcome=outcome)


def withdraw(db: Session, screening: Screening, user: User, reason: str | None) -> None:
    workflow.advance(db, screening, "withdraw", user, reason)
    screening.closed_at, screening.closed_reason = now(), "Patient withdrew"
    screening.consent.withdrawn_at = now()
    if r := screening.referral:
        for a in r.appointments:
            if a.status == "booked":
                a.status, a.change_reason = "cancelled", "Patient withdrew"
        if r.status != "completed":
            r.status = "cancelled"
        notify(db, staff(db, ECHO, r.echo_facility.facility_id), "withdrawn", f"Patient withdrew: {screening.code}",
               "The Echo appointment has been released.", None)
    follow_up.cancel_all(db, screening)
    audit(db, user, "screening.withdrawn", "screening", screening.id)

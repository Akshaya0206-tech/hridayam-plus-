"""The patient journey as an explicit state machine.

Every status change in the application goes through `advance`. An action that is
not listed for the current status is refused, whatever the frontend shows.
"""
from dataclasses import dataclass

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.errors import Forbidden, WorkflowError
from app.models import JourneyEvent, Screening, User
from app.security.roles import DOCTOR, ECHO, NURSE

STATUSES = {
    "draft": "Assessment in progress",
    "emergency": "Urgent clinical assessment",
    "ineligible": "Not eligible for AI screening",
    "eligible": "Awaiting ECG",
    "ecg_recorded": "ECG recorded",
    "awaiting_review": "Awaiting doctor review",
    "repeat_ecg": "Repeat ECG requested",
    "normal_pathway": "Normal clinical pathway",
    "referral_approved": "Referral approved, booking needed",
    "echo_booked": "Echo booked",
    "appointment_missed": "Echo appointment missed",
    "result_returned": "Echo result returned",
    "follow_up": "Treatment plan and follow-up",
    "closed": "Closed",
    "withdrawn": "Patient withdrew",
}
TERMINAL = {"closed", "withdrawn"}


@dataclass(frozen=True)
class Transition:
    step: str
    sources: frozenset[str]
    target: str
    roles: frozenset[str]


def _t(step: str, sources: set[str], target: str, *roles: str) -> Transition:
    return Transition(step, frozenset(sources), target, frozenset(roles))


BEFORE_SUBMISSION = {"draft", "ineligible", "eligible", "ecg_recorded", "repeat_ecg"}

TRANSITIONS = {
    "raise_emergency": _t("Emergency escalated", BEFORE_SUBMISSION, "emergency", NURSE),
    "escalate_urgent": _t("Escalated by Medical Officer", {"awaiting_review"}, "emergency", DOCTOR),
    "resolve_emergency_close": _t("Emergency managed", {"emergency"}, "closed", DOCTOR),
    "resolve_emergency_resume": _t("Patient stable, screening resumed", {"emergency"}, "draft", DOCTOR),
    "resolve_emergency_review": _t("Patient stable, back to review", {"emergency"}, "awaiting_review", DOCTOR),
    "mark_eligible": _t("Eligibility confirmed", {"draft", "ineligible"}, "eligible", NURSE),
    "mark_ineligible": _t("Not eligible", {"draft", "ineligible"}, "ineligible", NURSE),
    "record_ecg": _t("ECG recorded", {"eligible", "ecg_recorded", "repeat_ecg"}, "ecg_recorded", NURSE),
    "submit": _t("Submitted to Medical Officer", {"ecg_recorded"}, "awaiting_review", NURSE),
    "request_repeat_ecg": _t("Repeat ECG requested", {"awaiting_review"}, "repeat_ecg", DOCTOR),
    "no_referral": _t("Normal clinical pathway", {"awaiting_review"}, "normal_pathway", DOCTOR),
    "approve_referral": _t("Echo referral approved", {"awaiting_review"}, "referral_approved", DOCTOR),
    "book": _t("Echo appointment booked", {"referral_approved", "appointment_missed"}, "echo_booked", DOCTOR, NURSE, ECHO),
    "reschedule": _t("Echo appointment rescheduled", {"echo_booked"}, "echo_booked", DOCTOR, NURSE, ECHO),
    "cancel_booking": _t("Echo appointment cancelled", {"echo_booked"}, "referral_approved", DOCTOR, NURSE, ECHO),
    "miss": _t("Echo appointment missed", {"echo_booked"}, "appointment_missed", ECHO),
    "finalise_result": _t("Echo result returned to PHC", {"echo_booked"}, "result_returned", ECHO),
    "record_treatment": _t("Treatment plan recorded", {"result_returned", "follow_up"}, "follow_up", DOCTOR),
    "close": _t("Patient journey closed", {"follow_up", "normal_pathway"}, "closed", DOCTOR),
    "withdraw": _t("Patient withdrew", set(STATUSES) - TERMINAL - {"emergency"}, "withdrawn", NURSE, DOCTOR),
}


def add_event(db: Session, screening: Screening, user: User, step: str, detail: str | None = None, source: str | None = None):
    seq = (db.scalar(select(func.max(JourneyEvent.seq)).where(JourneyEvent.screening_id == screening.id)) or 0) + 1
    db.add(
        JourneyEvent(
            screening_id=screening.id, seq=seq, step=step, detail=detail, from_status=source,
            to_status=screening.status, actor_role=user.role_code, actor_name=user.name,
        )
    )
    db.flush()


def check(screening: Screening, action: str, user: User) -> Transition:
    transition = TRANSITIONS[action]
    if user.role_code not in transition.roles:
        raise Forbidden("Your role does not have permission for this action.")
    if screening.status not in transition.sources:
        raise WorkflowError(
            f"This step is not available while the record is '{STATUSES[screening.status]}'.",
            details={"status": screening.status, "action": action},
        )
    return transition


def advance(db: Session, screening: Screening, action: str, user: User, detail: str | None = None) -> None:
    transition = check(screening, action, user)
    source, screening.status = screening.status, transition.target
    add_event(db, screening, user, transition.step, detail, source)


def allowed_actions(screening: Screening, user: User) -> list[str]:
    return [
        name for name, t in TRANSITIONS.items() if user.role_code in t.roles and screening.status in t.sources
    ]

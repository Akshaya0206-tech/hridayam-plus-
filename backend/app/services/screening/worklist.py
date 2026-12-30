"""Splits a role's patients into what needs action now, what is waiting on someone else, and what is finished."""
from sqlalchemy import Select, and_, or_, select

from app.models import FollowUpTask, Screening
from app.security.roles import DOCTOR

NURSE_TODO = ("draft", "eligible", "ecg_recorded", "repeat_ecg", "referral_approved", "appointment_missed")
NURSE_WAITING = ("awaiting_review", "emergency")
DOCTOR_TODO = ("emergency", "awaiting_review", "referral_approved", "appointment_missed", "result_returned")
DOCTOR_WAITING = ("repeat_ecg", "echo_booked")
FINISHED = ("normal_pathway", "closed", "withdrawn")


def worklist(query: Select, role: str, part: str) -> Select:
    if role != DOCTOR:
        groups = {"todo": NURSE_TODO, "waiting": NURSE_WAITING}
        return query.where(Screening.status.in_(groups[part]) if part in groups else Screening.status.not_in(NURSE_TODO + NURSE_WAITING))
    asha_open = Screening.id.in_(select(FollowUpTask.screening_id).where(FollowUpTask.status == "open"))
    if part == "todo":  # once the ASHA visit is done, the doctor closes the case
        return query.where(or_(Screening.status.in_(DOCTOR_TODO), and_(Screening.status == "follow_up", ~asha_open)))
    if part == "waiting":
        return query.where(or_(Screening.status.in_(DOCTOR_WAITING), and_(Screening.status == "follow_up", asha_open)))
    return query.where(Screening.status.in_(FINISHED), Screening.submitted_at.is_not(None))

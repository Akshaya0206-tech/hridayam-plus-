"""Record-level access: a role check alone is never enough to open a patient record."""
from sqlalchemy import Select, or_, select
from sqlalchemy.orm import Session

from app.core.errors import Forbidden, NotFound
from app.models import EchoFacility, FollowUpTask, Patient, Referral, Screening, User
from app.security.roles import ASHA, DOCTOR, ECHO, NURSE


def echo_ids(db: Session, user: User) -> list[str]:
    return list(db.scalars(select(EchoFacility.id).where(EchoFacility.facility_id.in_(user.facility_ids))))


def scope_screenings(query: Select, db: Session, user: User) -> Select:
    if user.role_code == NURSE:
        # A nurse may register a patient at another PHC, and keeps access to those records only.
        return query.where(or_(Screening.facility_id.in_(user.facility_ids), Screening.nurse_id == user.id))
    if user.role_code == DOCTOR:
        return query.where(Screening.facility_id.in_(user.facility_ids))
    if user.role_code == ECHO:
        return query.where(
            Screening.id.in_(select(Referral.screening_id).where(Referral.echo_facility_id.in_(echo_ids(db, user))))
        )
    raise Forbidden("Your role cannot open clinical screening records.")


def assigned_to(doctor: User):
    """Sent to this doctor, or to nobody who can act on it."""
    inactive = select(User.id).where(User.is_active.is_(False))
    return or_(Screening.assigned_doctor_id == doctor.id, Screening.assigned_doctor_id.is_(None), Screening.assigned_doctor_id.in_(inactive))


def get_screening(db: Session, user: User, screening_id: str) -> Screening:
    found = db.scalar(scope_screenings(select(Screening).where(Screening.id == screening_id), db, user))
    if not found:
        # Same answer for "missing" and "not yours", so IDs cannot be probed.
        raise NotFound("Screening record not found.")
    return found


def scope_referrals(query: Select, db: Session, user: User) -> Select:
    if user.role_code in (NURSE, DOCTOR):
        return query.where(
            Referral.screening_id.in_(scope_screenings(select(Screening.id), db, user))
        )
    if user.role_code == ECHO:
        return query.where(Referral.echo_facility_id.in_(echo_ids(db, user)))
    raise Forbidden("Your role cannot open referral records.")


def get_referral(db: Session, user: User, referral_id: str) -> Referral:
    found = db.scalar(scope_referrals(select(Referral).where(Referral.id == referral_id), db, user))
    if not found:
        raise NotFound("Referral not found.")
    return found


def get_patient(db: Session, user: User, patient_id: str) -> Patient:
    query = select(Patient).where(Patient.id == patient_id)
    if user.role_code in (NURSE, DOCTOR):
        query = query.where(or_(
            Patient.facility_id.in_(user.facility_ids), Patient.id.in_(scope_screenings(select(Screening.patient_id), db, user))
        ))
    elif user.role_code == ECHO:
        query = query.where(
            Patient.id.in_(scope_screenings(select(Screening.patient_id), db, user))
        )
    else:
        raise Forbidden("Your role cannot open patient records.")
    found = db.scalar(query)
    if not found:
        raise NotFound("Patient record not found.")
    return found


def get_task(db: Session, user: User, task_id: str) -> FollowUpTask:
    query = select(FollowUpTask).where(FollowUpTask.id == task_id)
    if user.role_code == ASHA:
        query = query.where(FollowUpTask.asha_id == user.id)
    elif user.role_code in (DOCTOR, NURSE):
        query = query.where(FollowUpTask.screening_id.in_(scope_screenings(select(Screening.id), db, user)))
    else:
        raise Forbidden("Your role cannot open follow-up tasks.")
    found = db.scalar(query)
    if not found:
        raise NotFound("Follow-up task not found.")
    return found


__all__ = ["assigned_to", "echo_ids", "scope_screenings", "get_screening", "scope_referrals", "get_referral", "get_patient", "get_task"]

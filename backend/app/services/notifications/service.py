from collections.abc import Iterable
from datetime import datetime, time

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.clock import today
from app.models import FacilityAssignment, Notification, Screening, User
from app.security.roles import ADMIN, DOCTOR, NURSE


def staff(db: Session, role: str, facility_id: str | None = None) -> list[User]:
    query = select(User).where(User.role_code == role, User.is_active.is_(True))
    if facility_id:
        query = query.where(
            User.id.in_(select(FacilityAssignment.user_id).where(FacilityAssignment.facility_id == facility_id))
        )
    return list(db.scalars(query))


def nurses_for(db: Session, screening: Screening) -> list[User]:
    """Nurses at the PHC, plus the nurse who registered the patient if they work elsewhere."""
    return [*staff(db, NURSE, screening.facility_id), *([screening.nurse] if screening.nurse.is_active else [])]


def doctors_for(db: Session, screening: Screening) -> list[User]:
    """The patient's own doctor. Everyone at the PHC if there is none, or if that doctor has left."""
    everyone = staff(db, DOCTOR, screening.facility_id)
    return [d for d in everyone if d.id == screening.assigned_doctor_id] or everyone


def notify(
    db: Session, users: Iterable[User], kind: str, title: str, body: str, link: str | None = None, severity: str = "info"
) -> None:
    for user in {u.id: u for u in users}.values():
        db.add(Notification(user_id=user.id, kind=kind, title=title, body=body, link=link, severity=severity))


def notify_admins_once_today(db: Session, kind: str, title: str, body: str, link: str) -> None:
    start = datetime.combine(today(), time.min)
    already = db.scalar(
        select(Notification.id)
        .where(Notification.kind == kind, Notification.title == title, Notification.created_at >= start)
        .limit(1)
    )
    if not already:
        notify(db, staff(db, ADMIN), kind, title, body, link, "warning")

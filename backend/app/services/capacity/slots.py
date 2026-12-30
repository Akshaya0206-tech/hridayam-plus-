"""Generates bookable Echo slots from working hours and daily capacity."""
from datetime import date, datetime, time, timedelta

from sqlalchemy import delete, exists, func, select
from sqlalchemy.orm import Session

from app.core.clock import today
from app.models import Appointment, AppointmentSlot, EchoFacility

SLOT_HORIZON_DAYS = 35
LUNCH = (time(13, 0), time(14, 0))


def day_slots(echo: EchoFacility, day: date) -> list[datetime]:
    """Start times for one working day (Sunday closed), limited by hours and daily capacity."""
    if day.weekday() == 6:
        return []
    current = datetime.combine(day, time.fromisoformat(echo.facility.opens_at))
    closing = datetime.combine(day, time.fromisoformat(echo.facility.closes_at))
    step, out = timedelta(minutes=echo.slot_minutes), []
    while current + step <= closing and len(out) < echo.daily_slots:
        if not (LUNCH[0] <= current.time() < LUNCH[1]):
            out.append(current)
        current += step
    return out


def ensure_slots(db: Session, echo: EchoFacility, start: date | None = None) -> None:
    start = start or today()
    end = today() + timedelta(days=SLOT_HORIZON_DAYS)
    last = db.scalar(select(func.max(AppointmentSlot.starts_at)).where(AppointmentSlot.echo_facility_id == echo.id))
    day = max(start, last.date() + timedelta(days=1)) if last else start
    while day <= end:
        for begins in day_slots(echo, day):
            db.add(AppointmentSlot(echo_facility_id=echo.id, starts_at=begins, ends_at=begins + timedelta(minutes=echo.slot_minutes)))
        day += timedelta(days=1)
    db.flush()


def rebuild_future_slots(db: Session, echo: EchoFacility) -> None:
    """Apply new hours or capacity from tomorrow. Slots that ever held an appointment are kept."""
    first = datetime.combine(today() + timedelta(days=1), time.min)
    db.execute(
        delete(AppointmentSlot).where(
            AppointmentSlot.echo_facility_id == echo.id, AppointmentSlot.starts_at >= first,
            ~exists().where(Appointment.slot_id == AppointmentSlot.id),
        ).execution_options(synchronize_session=False)
    )
    kept: dict[date, list[tuple[datetime, datetime]]] = {}
    for s in db.scalars(select(AppointmentSlot).where(AppointmentSlot.echo_facility_id == echo.id, AppointmentSlot.starts_at >= first)).all():
        kept.setdefault(s.starts_at.date(), []).append((s.starts_at, s.ends_at))
    day = first.date()
    while day <= today() + timedelta(days=SLOT_HORIZON_DAYS):
        taken = kept.get(day, [])
        room = echo.daily_slots - len(taken)
        for begins in day_slots(echo, day):
            ends = begins + timedelta(minutes=echo.slot_minutes)
            if room <= 0:
                break
            if not any(begins < e and s < ends for s, e in taken):
                db.add(AppointmentSlot(echo_facility_id=echo.id, starts_at=begins, ends_at=ends))
                room -= 1
        day += timedelta(days=1)
    db.flush()

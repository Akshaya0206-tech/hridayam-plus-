"""Echo slots and appointments."""
from datetime import datetime, time

from sqlalchemy import exists, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.clock import now
from app.core.errors import AppError, Conflict, Forbidden, NotFound, WorkflowError
from app.models import Appointment, AppointmentSlot, Facility, Referral, User
from app.security.access import echo_ids
from app.security.roles import DOCTOR, ECHO
from app.services.capacity.engine import review_capacity
from app.services.follow_up import on_booked, on_booking_cancelled, on_missed
from app.services.governance.audit import audit
from app.services.notifications.service import doctors_for, notify, staff
from app.services.capacity.slots import ensure_slots
from app.services.screening import workflow

class SlotTaken(Conflict):
    code = "slot_unavailable"


def _is_free():
    return ~exists().where(
        Appointment.slot_id == AppointmentSlot.id, Appointment.status.in_(["booked", "completed", "missed"])
    )


def available_slots(db: Session, referral: Referral, limit_per_facility: int = 40) -> dict:
    phc: Facility = referral.screening.facility
    deadline = datetime.combine(referral.target_date, time.max)
    facilities = []
    for link in phc.echo_links:
        echo = link.echo_facility
        ensure_slots(db, echo)
        slots = []
        if echo.equipment_status == "working" and echo.facility.is_active:
            slots = db.scalars(
                select(AppointmentSlot).where(
                    AppointmentSlot.echo_facility_id == echo.id, AppointmentSlot.starts_at > now(),
                    AppointmentSlot.is_blocked.is_(False), _is_free(),
                ).order_by(AppointmentSlot.starts_at).limit(limit_per_facility)
            ).all()
        facilities.append({
            "echo_facility_id": echo.id, "name": echo.facility.name, "rank": link.rank,
            "equipment_status": echo.equipment_status,
            "slots": [{"id": s.id, "starts_at": s.starts_at, "within_target": s.starts_at <= deadline} for s in slots],
        })
    return {
        "target_date": referral.target_date, "priority": referral.priority, "facilities": facilities,
        "shortage": not any(s["within_target"] for f in facilities for s in f["slots"]),
    }


def _claim_slot(db: Session, referral: Referral, slot_id: str, user: User) -> Appointment:
    slot = db.get(AppointmentSlot, slot_id)
    if not slot:
        raise NotFound("Appointment slot not found.")
    linked = {link.echo_facility_id for link in referral.screening.facility.echo_links} | {referral.echo_facility_id}
    if slot.echo_facility_id not in linked:
        raise Forbidden("This Echo facility is not linked to the patient's PHC.")
    if user.role_code == ECHO and slot.echo_facility_id not in echo_ids(db, user):
        raise Forbidden("You can only book slots at your own facility.")
    if slot.starts_at <= now():
        raise SlotTaken("This slot is in the past. Choose another slot.")
    if slot.is_blocked or slot.echo_facility.equipment_status != "working" or not slot.echo_facility.facility.is_active:
        raise SlotTaken("This slot is not open for booking. Choose another slot.")
    appointment = Appointment(referral_id=referral.id, slot_id=slot.id, booked_by=user.id)
    try:
        with db.begin_nested():  # the partial unique index decides when two people book together
            db.add(appointment)
            db.flush()
    except IntegrityError:
        raise SlotTaken("This slot has just been booked for another patient. Choose another slot.")
    db.refresh(appointment)
    db.expire(referral, ["appointments"])
    referral.echo_facility_id = slot.echo_facility_id
    referral.status = "booked"
    db.flush()
    db.expire(referral, ["echo_facility"])
    return appointment


def _when(a: Appointment) -> str:
    return f"{a.slot.starts_at:%d %b %Y, %I:%M %p} at {a.slot.echo_facility.facility.name}"


def book(db: Session, referral: Referral, slot_id: str, user: User) -> Appointment:
    workflow.check(referral.screening, "book", user)
    appointment = _claim_slot(db, referral, slot_id, user)
    workflow.advance(db, referral.screening, "book", user, _when(appointment))
    on_booked(db, referral, appointment)
    notify(
        db, staff(db, ECHO, appointment.slot.echo_facility.facility_id), "appointment_booked",
        f"Echo booked: {referral.screening.code} ({referral.priority})", _when(appointment), f"/echo/referrals/{referral.id}",
    )
    audit(db, user, "appointment.booked", "appointment", appointment.id, referral=referral.code)
    review_capacity(db, appointment.slot.echo_facility)
    return appointment


def _live(appointment: Appointment) -> None:
    if appointment.status != "booked":
        raise WorkflowError(f"This appointment is already {appointment.status}.")


def reschedule(db: Session, appointment: Appointment, slot_id: str, reason: str, user: User) -> Appointment:
    _live(appointment)
    referral, old_echo = appointment.referral, appointment.slot.echo_facility
    workflow.check(referral.screening, "reschedule", user)
    if slot_id == appointment.slot_id:
        raise AppError("Choose a different slot.")
    appointment.status, appointment.change_reason, appointment.reschedule_requested = "rescheduled", reason, False
    db.flush()
    new = _claim_slot(db, referral, slot_id, user)
    workflow.advance(db, referral.screening, "reschedule", user, f"New time: {_when(new)}")
    on_booked(db, referral, new)
    notify(
        db, [*doctors_for(db, referral.screening), *staff(db, ECHO, new.slot.echo_facility.facility_id)],
        "appointment_rescheduled", f"Echo rescheduled: {referral.screening.code}", _when(new), None,
    )
    audit(db, user, "appointment.rescheduled", "appointment", new.id, previous=appointment.id)
    for echo in {old_echo.id: old_echo, new.slot.echo_facility_id: new.slot.echo_facility}.values():
        review_capacity(db, echo)
    return new


def cancel(db: Session, appointment: Appointment, reason: str, user: User) -> None:
    _live(appointment)
    referral = appointment.referral
    workflow.advance(db, referral.screening, "cancel_booking", user, reason)
    appointment.status, appointment.change_reason = "cancelled", reason
    referral.status = "awaiting_booking"
    on_booking_cancelled(db, referral)
    notify(
        db, doctors_for(db, referral.screening), "appointment_cancelled",
        f"Echo cancelled: {referral.screening.code}", "The referral is still approved and needs a new booking.",
        f"/doctor/review/{referral.screening_id}", "warning",
    )
    audit(db, user, "appointment.cancelled", "appointment", appointment.id)


def mark_missed(db: Session, appointment: Appointment, user: User) -> None:
    _live(appointment)
    if appointment.slot.starts_at > now():
        raise WorkflowError("An appointment can only be marked missed after its start time.")
    referral = appointment.referral
    workflow.advance(db, referral.screening, "miss", user, _when(appointment))
    appointment.status, referral.status = "missed", "missed"
    on_missed(db, referral, appointment)
    notify(
        db, doctors_for(db, referral.screening), "appointment_missed",
        f"Echo missed: {referral.screening.code}", "The ASHA worker has been asked to contact the patient.",
        f"/doctor/review/{referral.screening_id}", "warning",
    )
    audit(db, user, "appointment.missed", "appointment", appointment.id)



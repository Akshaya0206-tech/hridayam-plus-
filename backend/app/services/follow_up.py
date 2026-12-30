"""ASHA follow-up tasks. Text shown to patients comes only from approved templates."""
from datetime import date, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.clock import now, today
from app.core.errors import Conflict, WorkflowError
from app.models import Appointment, FollowUpAction, FollowUpTask, Referral, Screening, User
from app.security.roles import ASHA, ECHO
from app.services.governance.audit import audit
from app.services.notifications.service import doctors_for, notify, nurses_for, staff
from app.services.notifications.templates import render
from app.services.screening.workflow import add_event

ACTIONS = {
    "contacted": "Patient contacted",
    "reminder_delivered": "Reminder delivered",
    "contact_failed": "Could not contact patient",
    "transport_difficulty": "Transport difficulty",
    "patient_unavailable": "Patient unavailable",
    "request_reschedule": "New appointment requested",
    "completed": "Follow-up completed",
    "escalate": "Problem sent to PHC",
}
# Problems the PHC should hear about straight away.
ALERT_PHC = {"transport_difficulty", "patient_unavailable", "request_reschedule", "escalate", "contact_failed"}


def assigned_asha(db: Session, screening: Screening) -> User | None:
    patient = screening.patient
    if patient.asha_id and (user := db.get(User, patient.asha_id)) and user.is_active:
        return user
    workers = staff(db, ASHA, screening.facility_id)
    if workers:
        patient.asha_id = workers[0].id
        return workers[0]
    return None


def _open_tasks(db: Session, screening_id: str, *kinds: str) -> list[FollowUpTask]:
    return list(db.scalars(select(FollowUpTask).where(
        FollowUpTask.screening_id == screening_id, FollowUpTask.status == "open", FollowUpTask.kind.in_(kinds)
    )))


def _create(db: Session, screening: Screening, kind: str, due: date, instructions: str, template: str, authorised_by: str):
    worker = assigned_asha(db, screening)
    if not worker:
        notify(db, doctors_for(db, screening), "no_asha", f"No ASHA worker for {screening.code}",
               "Assign an ASHA worker to this PHC so the patient can be followed up.", f"/doctor/review/{screening.id}", "warning")
        return None
    task = FollowUpTask(screening_id=screening.id, asha_id=worker.id, kind=kind, due_date=due, instructions=instructions,
                        template_key=template, authorised_by=authorised_by)
    db.add(task)
    db.flush()
    return task


def on_booked(db: Session, referral: Referral, appointment: Appointment) -> None:
    screening, day = referral.screening, appointment.slot.starts_at.date()
    for task in _open_tasks(db, screening.id, "missed_echo"):
        task.status, task.completed_at, task.version = "completed", now(), task.version + 1
    text = "Remind the patient about the Echo appointment and check that travel is arranged."
    due = max(today(), day - timedelta(days=1))
    existing = _open_tasks(db, screening.id, "attend_echo")
    if existing:
        task = existing[0]
        task.due_date, task.version = due, task.version + 1
        title = "Echo appointment changed"
    else:
        task = _create(db, screening, "attend_echo", due, text, "echo_reminder", referral.approved_by)
        title = "New follow-up task"
        if task:
            add_event(db, screening, _actor(db, referral), "ASHA follow-up task created")
    if task:
        notify(db, [task.asha], "follow_up_task", title,
               f"{screening.code}: Echo on {appointment.slot.starts_at:%d %b, %I:%M %p} at {appointment.slot.echo_facility.facility.name}",
               f"/asha/tasks/{task.id}")


def _actor(db: Session, referral: Referral) -> User:
    return db.get(User, referral.approved_by)


def on_booking_cancelled(db: Session, referral: Referral) -> None:
    for task in _open_tasks(db, referral.screening_id, "attend_echo"):
        task.status, task.version = "cancelled", task.version + 1


def on_missed(db: Session, referral: Referral, appointment: Appointment) -> None:
    on_booking_cancelled(db, referral)
    task = _create(db, referral.screening, "missed_echo", today() + timedelta(days=2),
                   "The patient missed the Echo appointment. Find out why and help choose a new date.",
                   "echo_missed", referral.approved_by)
    if task:
        notify(db, [task.asha], "appointment_missed", "Missed Echo appointment",
               f"{referral.screening.code}: missed on {appointment.slot.starts_at:%d %b} at {appointment.slot.echo_facility.facility.name}",
               f"/asha/tasks/{task.id}", "warning")


def on_result(db: Session, referral: Referral) -> None:
    for task in _open_tasks(db, referral.screening_id, "attend_echo", "missed_echo"):
        task.status, task.completed_at, task.version = "completed", now(), task.version + 1


def on_treatment(db: Session, screening: Screening, doctor: User, due: date) -> FollowUpTask | None:
    existing = _open_tasks(db, screening.id, "after_result")
    if existing:
        existing[0].due_date, existing[0].version = due, existing[0].version + 1
        return existing[0]
    task = _create(db, screening, "after_result", due, "Ask the patient to visit the PHC doctor. The doctor will explain the result.",
                   "phc_visit", doctor.id)
    if task:
        notify(db, [task.asha], "follow_up_task", "New follow-up task",
               f"{screening.code}: PHC visit needed by {due:%d %b}", f"/asha/tasks/{task.id}")
    return task


def cancel_all(db: Session, screening: Screening) -> None:
    for task in _open_tasks(db, screening.id, "attend_echo", "missed_echo", "after_result"):
        task.status, task.version = "cancelled", task.version + 1


def has_open(db: Session, screening: Screening) -> bool:
    return bool(_open_tasks(db, screening.id, "after_result"))


def record_action(db: Session, task: FollowUpTask, user: User, action: str, note: str | None,
                  base_version: int | None = None, offline: bool = False) -> FollowUpTask:
    if base_version is not None and base_version != task.version:
        raise Conflict("This task changed after you last opened it. Check the new details and record your update again.",
                       code="sync_conflict", details={"task_id": task.id, "current_version": task.version})
    if task.status != "open":
        raise WorkflowError("This follow-up task is already finished.")
    screening = task.screening
    db.add(FollowUpAction(task_id=task.id, user_id=user.id, action=action, note=note, recorded_offline=offline))
    task.version += 1
    if action == "completed":
        task.status, task.completed_at = "completed", now()
    if action == "escalate":
        task.is_escalated = True
    if action == "request_reschedule" and screening.referral and (appt := screening.referral.current_appointment):
        appt.reschedule_requested = True
        notify(db, staff(db, ECHO, appt.slot.echo_facility.facility_id), "reschedule_requested",
               f"New date requested: {screening.code}", "The ASHA worker asked for a different Echo date.",
               f"/echo/referrals/{screening.referral.id}", "warning")
    if action in ALERT_PHC or action == "completed":
        doctors, nurses = doctors_for(db, screening), nurses_for(db, screening)
        severity = "info" if action == "completed" else "warning"
        title = f"{ACTIONS[action]}: {screening.code}"
        notify(db, doctors, "follow_up_update", title, note or "Update from the ASHA worker.", f"/doctor/review/{screening.id}", severity)
        if action != "completed":
            notify(db, nurses, "follow_up_update", title, note or "Update from the ASHA worker.", f"/nurse/screenings/{screening.id}", severity)
    add_event(db, screening, user, f"ASHA: {ACTIONS[action]}")
    audit(db, user, f"follow_up.{action}", "follow_up_task", task.id, offline=offline)
    return task


def message_preview(task: FollowUpTask) -> dict[str, str]:
    screening = task.screening
    appt = screening.referral.current_appointment if screening.referral else None
    name = screening.patient.identity.full_name if screening.patient.identity else ""
    if task.template_key == "phc_visit" or not appt:
        return render("phc_visit", name=name, place=screening.facility.name, date=f"{task.due_date:%d-%m-%Y}")
    start = appt.slot.starts_at
    return render(task.template_key, name=name, place=appt.slot.echo_facility.facility.name,
                  date=f"{start:%d-%m-%Y}", time=f"{start:%H:%M}")

"""Turns records into API responses, one shape per audience."""
from sqlalchemy.orm import Session

from app.core.rules import clinical_rules, label_for
from app.models import Appointment, EchoResult, EcgRecording, Facility, FollowUpTask, Patient, Referral, Screening, User
from app.security.roles import ASHA, DOCTOR, ECHO, NURSE
from app.services.follow_up import ACTIONS, message_preview
from app.services.referrals.review import ai_outcome, suggested_priority
from app.services.screening.stages import journey_stages
from app.services.screening.workflow import STATUSES, allowed_actions


def user_out(u: User) -> dict:
    return {
        "id": u.id, "name": u.name, "email": u.email, "staff_id": u.staff_id, "phone": u.phone, "role": u.role_code,
        "role_name": u.role.name, "language": u.language, "is_active": u.is_active, "last_login_at": u.last_login_at,
        "facilities": [{"id": a.facility_id, "name": a.facility.name, "type": a.facility.type} for a in u.assignments],
    }


def facility_out(f: Facility) -> dict:
    return {
        "id": f.id, "name": f.name, "code": f.code, "type": f.type, "district_id": f.district_id, "district": f.district.name,
        "address": f.address, "opens_at": f.opens_at, "closes_at": f.closes_at, "is_active": f.is_active,
        "ecg_device": f.ecg_device, "ecg_working": f.ecg_working, "equipment_notes": f.equipment_notes,
        "ai_enabled": f.ai_enabled, "ai_pause_reason": f.ai_pause_reason, "ai_changed_at": f.ai_changed_at,
        "echo": {"id": f.echo.id, "daily_slots": f.echo.daily_slots, "slot_minutes": f.echo.slot_minutes,
                 "equipment_status": f.echo.equipment_status} if f.echo else None,
        "echo_links": [{"echo_facility_id": x.echo_facility_id, "name": x.echo_facility.facility.name, "rank": x.rank}
                       for x in f.echo_links],
    }


def patient_out(p: Patient) -> dict:
    i = p.identity
    return {
        "id": p.id, "code": p.code, "age": p.age, "gender": p.gender, "name": i.full_name if i else None,
        "phone": i.phone if i else None, "village": i.village if i else None,
        "preferred_language": i.preferred_language if i else None, "np_ncd_id": i.np_ncd_id if i else None,
    }


def ecg_out(e: EcgRecording, viewer: User) -> dict:
    inf = e.inference
    ai = None
    if inf:
        ai = {
            "status": inf.status, "outcome": inf.outcome, "message": inf.message, "simulated": bool(inf.model_version and inf.model_version.is_demo),
            "model": {"name": inf.model_version.name, "version": inf.model_version.version} if inf.model_version else None,
            "created_at": inf.created_at,
        }
        # The nurse sees that analysis ran and whether to repeat the ECG. The flag itself goes to the doctor.
        if viewer.role_code == NURSE and inf.outcome in ("flagged", "not_flagged"):
            ai |= {"outcome": None, "status": "with_doctor", "message": "Analysis complete. The Medical Officer will review the result."}
    return {
        "id": e.id, "sequence": e.sequence, "file_name": e.file_name, "source": e.source, "sampling_rate": e.sampling_rate,
        "duration_seconds": e.duration_seconds, "leads": e.leads, "device": e.device, "quality_status": e.quality_status,
        "quality": e.quality, "created_at": e.created_at, "ai": ai,
    }


def appointment_out(a: Appointment, with_referral: bool = False) -> dict:
    out = {
        "id": a.id, "status": a.status, "slot_id": a.slot_id, "starts_at": a.slot.starts_at, "ends_at": a.slot.ends_at,
        "facility": a.slot.echo_facility.facility.name, "echo_facility_id": a.slot.echo_facility_id,
        "reschedule_requested": a.reschedule_requested, "change_reason": a.change_reason,
    }
    if with_referral:
        r = a.referral
        out |= {"referral_id": r.id, "referral_code": r.code, "priority": r.priority, "target_date": r.target_date,
                "screening_code": r.screening.code, "patient": patient_out(r.screening.patient), "from_facility": r.screening.facility.name}
    return out


def result_out(r: EchoResult) -> dict:
    return {
        "id": r.id, "exam_date": r.exam_date, "ef_percent": r.ef_percent, "findings": r.findings, "interpretation": r.interpretation,
        "recommendations": r.recommendations, "report_name": r.report_name, "status": r.status, "finalised_at": r.finalised_at,
        "physician": r.physician.name,
    }


def referral_out(r: Referral, viewer: User) -> dict:
    current = r.current_appointment
    result = r.result
    # Draft findings stay with the Echo team until the physician finalises them.
    show_result = result and (result.status == "final" or viewer.role_code == ECHO)
    return {
        "id": r.id, "code": r.code, "status": r.status, "priority": r.priority, "suggested_priority": r.suggested_priority,
        "priority_reason": r.priority_reason, "target_date": r.target_date, "approved_at": r.approved_at, "approved_by": r.doctor.name,
        "notes": r.notes, "is_audit": r.is_audit, "echo_facility": r.echo_facility.facility.name, "echo_facility_id": r.echo_facility_id,
        "from_facility": r.screening.facility.name, "screening_id": r.screening_id, "screening_code": r.screening.code,
        "screening_status": r.screening.status, "patient": patient_out(r.screening.patient),
        "appointment": appointment_out(current) if current else None,
        "appointments": [appointment_out(a) for a in r.appointments],
        "result": result_out(result) if show_result else None,
    }


def screening_row(s: Screening, viewer: User) -> dict:
    outcome = ai_outcome(s)
    if viewer.role_code == NURSE and outcome in ("flagged", "not_flagged"):
        outcome = None
    r = s.referral
    return {
        "id": s.id, "code": s.code, "status": s.status, "status_label": STATUSES[s.status], "created_at": s.created_at,
        "submitted_at": s.submitted_at, "category": s.category, "age": s.age_at_screening, "patient": patient_out(s.patient),
        "facility": s.facility.name, "facility_id": s.facility_id,
        "assigned_doctor": {"id": s.assigned_doctor.id, "name": s.assigned_doctor.name} if s.assigned_doctor else None, "ai_outcome": outcome, "ecg_count": len(s.ecgs), "audit_selected": s.audit_selected,
        "priority": r.priority if r else None, "referral_id": r.id if r else None,
    }


# Steps an ASHA worker may see. Leaves out assessments, emergencies and what the doctor decided or found.
ASHA_STEPS = {
    "Patient visit at PHC", "Consent recorded", "ECG recorded", "Submitted to Medical Officer", "Echo referral approved", "Echo appointment booked",
    "Echo appointment rescheduled", "Echo appointment cancelled", "Echo appointment missed", "ASHA follow-up task created",
    "Echo examination completed", "Echo result returned to PHC", "Treatment plan recorded", "Patient journey closed", "Patient withdrew",
}
APPOINTMENT_STEPS = {"Echo appointment booked", "Echo appointment rescheduled"}


def journey_out(s: Screening, viewer: User) -> dict:
    """One screening as a timeline. Clinical staff see everything, others see only steps and dates."""
    clinical = viewer.role_code in (DOCTOR, NURSE, ECHO)
    events = []
    for e in s.events:
        if viewer.role_code == ASHA and e.step not in ASHA_STEPS and not e.step.startswith("ASHA: "):
            continue
        shown = clinical or (viewer.role_code == ASHA and e.step in APPOINTMENT_STEPS)
        events.append({"id": e.id, "step": e.step, "detail": e.detail if shown else None, "status": e.to_status, "actor_role": e.actor_role,
                       "actor": e.actor_name, "created_at": e.created_at})
    return {"id": s.id, "code": s.code, "status": s.status, "status_label": STATUSES[s.status], "facility": s.facility.name,
            "created_at": s.created_at, "events": events, "stages": journey_stages(s)}


def screening_out(db: Session, s: Screening, viewer: User) -> dict:
    clinical = viewer.role_code in (DOCTOR, NURSE)
    return {
        **screening_row(s, viewer),
        "nurse": s.nurse.name, "consent": {"method": s.consent.method, "recorded_at": s.consent.recorded_at, "withdrawn_at": s.consent.withdrawn_at},
        "history": {"conditions": [{"key": c, "label": label_for("history", c)} for c in s.history.conditions], "notes": s.history.notes,
                    "np_ncd_registered": s.history.np_ncd_registered} if s.history else None,
        "symptoms": {"items": [{"key": c, "label": label_for("symptoms", c)} for c in s.symptoms.symptoms], "other": s.symptoms.other,
                     "onset": s.symptoms.onset} if s.symptoms else None,
        "red_flags_checked_at": s.red_flags_checked_at, "eligibility": s.eligibility,
        "emergencies": [emergency_out(e) for e in s.emergencies] if clinical else [],
        "ecgs": [ecg_out(e, viewer) for e in s.ecgs],
        "suggested_priority": suggested_priority(s) if viewer.role_code == DOCTOR and s.symptoms else None,
        "reviews": [{"id": r.id, "decision": r.decision, "ai_outcome": r.ai_outcome if viewer.role_code != NURSE else None,
                     "is_override": r.is_override, "override_reason": r.override_reason if viewer.role_code != NURSE else None,
                     "notes": r.notes, "doctor": r.doctor.name, "created_at": r.created_at} for r in s.reviews],
        "referral": referral_out(s.referral, viewer) if s.referral else None,
        "treatment": [{"id": t.id, "treatment_started": t.treatment_started, "plan": t.plan, "next_review_date": t.next_review_date,
                       "doctor": t.doctor.name, "created_at": t.created_at} for t in s.treatment] if clinical else [],
        "events": journey_out(s, viewer)["events"], "stages": journey_stages(s),
        "closed_reason": s.closed_reason, "actions": allowed_actions(s, viewer),
    }


def emergency_out(e, with_screening: bool = False) -> dict:
    out = {
        "id": e.id, "status": e.status, "notes": e.notes, "action_taken": e.action_taken, "created_at": e.created_at, "resolved_at": e.resolved_at,
        "flags": ["Escalated by Medical Officer" if f == "doctor_escalation" else label_for("red_flags", f) for f in e.flags],
    }
    if with_screening:
        s = e.screening
        out |= {"screening_id": s.id, "screening_code": s.code, "patient": patient_out(s.patient), "facility": s.facility.name}
    return out


def task_out(t: FollowUpTask, viewer: User | None = None) -> dict:
    """What an ASHA worker needs for the visit. No ECG, AI result, diagnosis or EF."""
    s = t.screening
    appt = s.referral.current_appointment if s.referral else None
    identity = s.patient.identity
    out = {
        "id": t.id, "kind": t.kind, "status": t.status, "due_date": t.due_date, "instructions": t.instructions, "version": t.version,
        "is_escalated": t.is_escalated, "completed_at": t.completed_at, "screening_code": s.code, "phc": s.facility.name,
        "asha": t.asha.name, "patient_name": identity.full_name if identity else "Name not recorded",
        "phone": identity.phone if identity else None, "village": identity.village if identity else None,
        "appointment": {"starts_at": appt.slot.starts_at, "facility": appt.slot.echo_facility.facility.name,
                        "address": appt.slot.echo_facility.facility.address, "status": appt.status,
                        "reschedule_requested": appt.reschedule_requested} if appt and t.kind != "after_result" else None,
        "last_action": ACTIONS[t.actions[-1].action] if t.actions else None,
    }
    if viewer:
        out["journey"] = journey_out(s, viewer)
        out["actions"] = [{"id": a.id, "label": ACTIONS[a.action], "note": a.note, "offline": a.recorded_offline, "created_at": a.created_at}
                          for a in t.actions]
        out["preferred_language"] = identity.preferred_language if identity else "en"
        out["message_preview"] = message_preview(t)
    return out


def public_rules() -> dict:
    r = clinical_rules()
    return {k: r[k] for k in ("version", "minimum_age", "red_flags", "symptoms", "history", "priority_targets_days", "ecg", "monitoring")}

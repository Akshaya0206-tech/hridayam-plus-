"""The nine stages every login sees. A stage is done only if a recorded event confirms it."""
from app.models import JourneyEvent, Screening

# key, name, events that complete it
STAGES = [
    ("registration", "Registration", {"Screening record created"}),
    ("screening", "Screening", {"Eligibility confirmed"}),
    ("ecg", "ECG recording", {"ECG recorded"}),
    ("review", "Doctor review", {"Echo referral approved", "Normal clinical pathway"}),
    ("approval", "Referral approval", {"Echo referral approved"}),
    ("booking", "Appointment booking", {"Echo appointment booked", "Echo appointment rescheduled"}),
    ("echo", "Echo examination", {"Echo examination completed", "Echo result returned to PHC"}),
    ("result", "Result return", {"Echo result returned to PHC"}),
    ("follow_up", "Follow-up", set()),  # completed by closing a case that was in follow-up
]
UNDONE_BY = {
    "Not eligible": "screening", "Patient stable, screening resumed": "screening", "Repeat ECG requested": "ecg",
    "Echo appointment cancelled": "booking", "Echo appointment missed": "booking",
}
CURRENT = {
    "draft": "screening", "ineligible": "screening", "eligible": "ecg", "repeat_ecg": "ecg", "ecg_recorded": "review", "awaiting_review": "review",
    "referral_approved": "booking", "appointment_missed": "booking", "echo_booked": "echo", "result_returned": "follow_up", "follow_up": "follow_up",
}


def journey_stages(screening: Screening) -> list[dict]:
    done: dict[str, JourneyEvent] = {}
    for event in screening.events:
        if event.step in UNDONE_BY:
            done.pop(UNDONE_BY[event.step], None)
        for key, _, steps in STAGES:
            if event.step in steps:
                done[key] = event
        if event.step == "Patient journey closed" and event.from_status == "follow_up":
            done["follow_up"] = event
    current = CURRENT.get(screening.status)
    # Emergencies stop routine steps. Closed, withdrawn and normal-care cases do not need the rest.
    rest = "pending" if current else "on_hold" if screening.status == "emergency" else "not_needed"
    return [
        {
            "key": key, "name": name, "state": "current" if key == current else "done" if key in done else rest,
            "at": done[key].created_at if key in done and key != current else None, "actor": done[key].actor_name if key in done and key != current else None,
            "actor_role": done[key].actor_role if key in done and key != current else None,
        }
        for key, name, _ in STAGES
    ]

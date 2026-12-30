"""The featured patient on the fully seeded database, handled by all five roles."""
from app.core.clock import today
from app.database.session import SessionLocal
from app.models import Facility, FollowUpTask, Patient, Referral, Screening
from seed.seed import reset_database


def test_lakshmi_journey_across_five_roles(api):
    reset_database()
    api.sessions.clear()
    with SessionLocal() as db:
        assert db.query(Patient).count() == 100
        assert {t: db.query(Facility).filter_by(type=t).count() for t in ("PHC", "CHC", "DH")} == {"PHC": 10, "CHC": 4, "DH": 2}
        assert {r.status for r in db.query(Referral)} >= {"awaiting_booking", "booked", "missed", "completed"}
        assert db.query(FollowUpTask).filter_by(status="open").count() > 3
        assert {s.status for s in db.query(Screening)} >= {
            "draft", "emergency", "ineligible", "eligible", "ecg_recorded", "awaiting_review", "repeat_ecg", "normal_pathway",
            "referral_approved", "echo_booked", "appointment_missed", "result_returned", "follow_up", "closed", "withdrawn"}
    before = api.admin.get("/analytics/overview")["totals"]
    assert before["screened"] > 70 and api.admin.get("/monitoring")["alerts"]

    # 1. Nurse
    s = api.nurse.get("/screenings?q=HP-0412")["items"][0]
    assert s["patient"]["name"] == "Lakshmi" and s["patient"]["age"] == 58 and s["status"] == "eligible"
    path = f"/screenings/{s['id']}"
    api.nurse.post(f"{path}/ecg/demo", {"key": "flagged_a"}, 201)
    api.send(s["id"])

    # 2. Medical Officer
    seen = api.doctor.get(path)
    assert seen["ecgs"][0]["ai"]["outcome"] == "flagged" and seen["suggested_priority"]["priority"] == "P2"
    ref = api.doctor.post(f"{path}/review", {"decision": "approve_referral", "priority": "P2", "notes": "Breathless on stairs"})["referral"]
    slot = next(x for x in api.slots(ref["id"]) if x["within_target"])
    api.doctor.post(f"/referrals/{ref['id']}/book", {"slot_id": slot["id"]}, 201)

    # 3. ASHA reminder
    task = next(t for t in api.asha.get("/follow-ups?status=open")["items"] if t["screening_code"] == "HP-0412")
    assert "Lakshmi" in api.asha.get(f"/follow-ups/{task['id']}")["message_preview"]["ta"]
    api.asha.post(f"/follow-ups/{task['id']}/actions", {"action": "reminder_delivered"})

    # 4. Echo doctor
    api.echo.put(f"/referrals/{ref['id']}/result", {"exam_date": str(today()), "ef_percent": 35, "findings": "Reduced pumping function", "interpretation": "low_ef"})
    api.echo.post(f"/referrals/{ref['id']}/result/finalise")

    # 5. Result is back at the PHC; doctor plans, ASHA completes, doctor closes
    assert api.doctor.get(path)["referral"]["result"]["ef_percent"] == 35
    api.doctor.post(f"{path}/close", {}, 409)
    api.doctor.post(f"{path}/treatment", {"treatment_started": True, "plan": "Treatment started, review in a week"})
    api.doctor.post(f"{path}/close", {}, 409)  # ASHA follow-up still open
    task = next(t for t in api.asha.get("/follow-ups?status=open")["items"] if t["screening_code"] == "HP-0412")
    assert task["kind"] == "after_result"
    api.asha.post(f"/follow-ups/{task['id']}/actions", {"action": "completed"})
    done = api.doctor.post(f"{path}/close", {"reason": "Follow-up complete"})
    assert done["status"] == "closed"
    steps = [e["step"] for e in done["events"]]
    order = ["Consent recorded", "ECG recorded", "Submitted to Medical Officer", "Echo referral approved", "Echo appointment booked",
             "Echo result returned to PHC", "Treatment plan recorded", "ASHA: Follow-up completed", "Patient journey closed"]
    assert [x for x in steps if x in order] == order

    # Programme Officer sees the totals move, without any identity
    after = api.admin.get("/analytics/overview")["totals"]
    for key in ("screened", "flagged", "referrals", "echo_completed", "confirmed_low_ef", "treatment_started"):
        assert after[key] == before[key] + 1, key

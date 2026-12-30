from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

import pytest
from sqlalchemy.exc import IntegrityError

from app.core.clock import today
from app.models import Appointment
from tests.conftest import move_slot_to_past

RESULT = {"exam_date": str(today()), "ef_percent": 35, "findings": "Reduced left ventricular function", "interpretation": "low_ef"}


def test_only_the_doctor_can_approve_a_referral(api):
    s = api.submitted()
    body = {"decision": "approve_referral", "priority": "P2"}
    for role in ("nurse", "echo", "asha", "admin"):
        getattr(api, role).post(f"/screenings/{s['id']}/review", body, 403)
    assert api.doctor.get("/referrals")["total"] == 0  # the AI flag alone created nothing
    assert api.doctor.post(f"/screenings/{s['id']}/review", body)["referral"]["code"].startswith("RF-")
    api.doctor.post(f"/screenings/{s['id']}/review", body, 409)


def test_override_needs_a_reason_in_both_directions(api):
    flagged, clear = api.submitted("flagged_a"), api.submitted("not_flagged_a")
    from app.database.session import SessionLocal
    from app.models import Screening
    with SessionLocal() as db:  # make sure the random audit pick does not interfere
        db.get(Screening, clear["id"]).audit_selected = False
        db.commit()
    for s, decision in ((flagged, {"decision": "normal_pathway"}), (clear, {"decision": "approve_referral", "priority": "P2"})):
        r = api.doctor.post(f"/screenings/{s['id']}/review", decision, 422)
        assert r["error"]["code"] == "override_reason_required"
        out = api.doctor.post(f"/screenings/{s['id']}/review", {**decision, "override_reason": "Clinical findings differ"})
        assert out["reviews"][0]["is_override"] and out["reviews"][0]["override_reason"] == "Clinical findings differ"
    assert api.admin.get("/audit-logs?action=review.")["items"][0]["detail"]["override"] is True


def test_priority_suggestion_and_target(api):
    s = api.submitted(symptoms=("breathless_activity", "leg_swelling"))
    detail = api.doctor.get(f"/screenings/{s['id']}")
    assert detail["suggested_priority"]["priority"] == "P1"
    out = api.doctor.post(f"/screenings/{s['id']}/review", {"decision": "approve_referral", "priority": "P2"})["referral"]
    assert (out["priority"], out["suggested_priority"], out["target_date"]) == ("P2", "P1", str(today() + timedelta(days=14)))


def test_booking_creates_asha_task_and_notifies(api):
    ref = api.booked()
    task = api.asha.get("/follow-ups?status=open")["items"][0]
    assert task["kind"] == "attend_echo" and task["appointment"]["starts_at"] == ref["appointment"]["starts_at"]
    assert any("Echo booked" in n["title"] for n in api.echo.get("/notifications")["items"])
    assert api.asha.get("/notifications/unread-count")["unread"] == 1
    text = str(api.asha.get(f"/follow-ups/{task['id']}")).lower()
    for word in ("flagged", "diabetes", "low_ef", "ef_percent", "breathless"):
        assert word not in text


def test_double_booking_is_refused(api, db):
    first = api.booked()
    second = api.referred()["referral"]["id"]
    r = api.doctor.post(f"/referrals/{second}/book", {"slot_id": first["appointment"]["slot_id"]}, 409)
    assert r["error"]["code"] == "slot_unavailable"
    assert api.doctor.get(f"/referrals/{second}")["status"] == "awaiting_booking"
    db.add(Appointment(referral_id=second, slot_id=first["appointment"]["slot_id"], booked_by=api.doctor.get("/auth/me")["id"]))
    with pytest.raises(IntegrityError):  # the database refuses it as well
        db.commit()


def test_simultaneous_booking_has_one_winner(api):
    refs = [api.referred()["referral"]["id"] for _ in range(4)]
    slot, doctor = api.slots(refs[0])[0]["id"], api.doctor
    with ThreadPoolExecutor(4) as pool:
        codes = sorted(pool.map(lambda r: doctor.raw("POST", f"/referrals/{r}/book", json={"slot_id": slot}).status_code, refs))
    assert codes == [201, 409, 409, 409]


def test_capacity_is_enforced_by_blocked_slots_and_maintenance(api):
    ref = api.referred()["referral"]["id"]
    slot = api.slots(ref)[0]["id"]
    api.echo.patch(f"/slots/{slot}", {"blocked": True, "reason": "Staff training"})
    assert slot not in [s["id"] for s in api.slots(ref)]
    api.doctor.post(f"/referrals/{ref}/book", {"slot_id": slot}, 409)
    site = next(f for f in api.admin.get("/facilities?type=DH")["items"] if "Maruthampettai" in f["name"])
    api.admin.put(f"/facilities/{site['id']}/echo-service", {"daily_slots": 10, "slot_minutes": 30, "equipment_status": "maintenance"})
    assert api.slots(ref) == []


def test_unavailable_slot_goes_to_waiting_list_and_warns_programme(api):
    ref = api.referred()["referral"]["id"]
    api.doctor.post(f"/referrals/{ref}/waitlist")
    assert any("No Echo slot" in n["title"] for n in api.admin.get("/notifications")["items"])
    assert api.doctor.get(f"/referrals/{ref}")["status"] == "awaiting_booking"


def test_reschedule_updates_task_and_frees_old_slot(api):
    ref = api.booked()
    old = ref["appointment"]
    task = api.asha.get("/follow-ups")["items"][0]
    api.asha.post(f"/follow-ups/{task['id']}/actions", {"action": "request_reschedule", "note": "Family function"})
    assert api.echo.get(f"/referrals/{ref['id']}")["appointment"]["reschedule_requested"]
    new_slot = api.slots(ref["id"], api.echo)[3]["id"]
    out = api.echo.post(f"/appointments/{old['id']}/reschedule", {"slot_id": new_slot, "reason": "Patient request"})
    assert out["appointment"]["slot_id"] == new_slot and not out["appointment"]["reschedule_requested"]
    assert old["slot_id"] in [s["id"] for s in api.slots(ref["id"])]
    tasks = api.asha.get("/follow-ups?status=open")["items"]
    assert len(tasks) == 1 and tasks[0]["appointment"]["starts_at"] == out["appointment"]["starts_at"]


def test_cancel_returns_referral_to_booking(api):
    ref = api.booked()
    out = api.doctor.post(f"/appointments/{ref['appointment']['id']}/cancel", {"reason": "Patient unwell"})
    assert out["status"] == "awaiting_booking" and out["appointment"] is None
    assert api.asha.get("/follow-ups?status=open")["items"] == []


def test_missed_appointment_flow(api, db):
    ref = api.booked()
    appt = ref["appointment"]["id"]
    api.echo.post(f"/appointments/{appt}/missed", None, 409)  # not before its time
    move_slot_to_past(db, appt)
    api.doctor.post(f"/appointments/{appt}/missed", None, 403)
    out = api.echo.post(f"/appointments/{appt}/missed")
    assert out["status"] == "missed" and out["screening_status"] == "appointment_missed"
    task = api.asha.get("/follow-ups?status=open")["items"][0]
    assert task["kind"] == "missed_echo"
    assert api.asha.get("/notifications")["items"][0]["severity"] in ("warning", "info")
    api.echo.put(f"/referrals/{ref['id']}/result", RESULT, 409)
    out = api.doctor.post(f"/referrals/{ref['id']}/book", {"slot_id": api.slots(ref["id"])[1]["id"]}, 201)
    assert out["appointment"]["status"] == "booked"
    assert [t["kind"] for t in api.asha.get("/follow-ups?status=open")["items"]] == ["attend_echo"]


def test_echo_result_validation_and_return_to_phc(api):
    ref = api.booked()
    path = f"/referrals/{ref['id']}/result"
    for bad in ({"ef_percent": 2}, {"ef_percent": 120}, {"exam_date": str(today() + timedelta(days=1))}, {"findings": ""}):
        api.echo.put(path, {**RESULT, **bad}, 422)
    api.doctor.put(path, RESULT, 403)
    api.echo.post(f"{path}/finalise", None, 409)
    # Interpretation is the physician's: a low number is not turned into a diagnosis.
    draft = api.echo.put(path, {**RESULT, "interpretation": "inconclusive"})
    assert draft["result"]["interpretation"] == "inconclusive"
    assert api.doctor.get(f"/referrals/{ref['id']}")["result"] is None  # drafts are not shared
    api.echo.upload(f"{path}/report", "report.pdf", b"MZ not a pdf", 415)
    api.echo.upload(f"{path}/report", "report.pdf", b"%PDF-1.4 demo", 200)
    api.echo.post(f"{path}/finalise")
    seen = api.doctor.get(f"/screenings/{ref['screening_id']}")
    assert seen["status"] == "result_returned" and seen["referral"]["result"]["ef_percent"] == 35
    assert api.doctor.raw("GET", f"{path}/report").content == b"%PDF-1.4 demo"
    assert any("Echo result returned" in n["title"] for n in api.doctor.get("/notifications")["items"])
    api.echo.put(path, RESULT, 409)
    assert api.admin.get("/audit-logs?action=echo_result.finalised")["total"] == 1


def test_asha_cannot_touch_clinical_records(api):
    ref = api.booked()
    api.asha.put(f"/referrals/{ref['id']}/result", RESULT, 403)
    api.asha.post(f"/appointments/{ref['appointment']['id']}/cancel", {"reason": "Because"}, 403)
    api.asha.post(f"/screenings/{ref['screening_id']}/close", {}, 403)


def test_audit_echo_is_not_an_override(api, db):
    from app.models import Screening

    s = api.submitted("not_flagged_a")
    db.get(Screening, s["id"]).audit_selected = True
    db.commit()
    out = api.doctor.post(f"/screenings/{s['id']}/review", {"decision": "approve_referral", "priority": "P3"})
    assert out["referral"]["is_audit"] and not out["reviews"][0]["is_override"]


def test_offline_sync_duplicates_and_conflicts(api):
    ref = api.booked()
    task = api.asha.get("/follow-ups")["items"][0]
    item = {"client_ref": "ref-0001-aaaa", "kind": "follow_up_action", "payload": {"task_id": task["id"], "body": {"action": "contacted", "base_version": task["version"]}}}
    sync = lambda role, *items: getattr(api, role).post("/sync/batch", {"items": list(items)})["items"]  # noqa: E731
    assert sync("asha", item)[0]["status"] == "applied"
    assert sync("asha", item)[0]["status"] == "duplicate"
    assert len(api.asha.get(f"/follow-ups/{task['id']}")["actions"]) == 1
    stale = {**item, "client_ref": "ref-0002-aaaa"}
    result = sync("asha", stale)[0]
    assert result["status"] == "conflict" and "changed after" in result["message"]
    assert len(api.asha.get(f"/follow-ups/{task['id']}")["actions"]) == 1

    other = api.referred()["referral"]["id"]
    booking = {"client_ref": "ref-0003-aaaa", "kind": "booking_request", "payload": {"referral_id": other, "slot_id": ref["appointment"]["slot_id"]}}
    assert sync("nurse", booking)[0]["status"] == "conflict"
    assert api.nurse.get(f"/referrals/{other}")["status"] == "awaiting_booking"

    draft = {"client_ref": "ref-0004-aaaa", "kind": "screening_draft", "payload": {
        "screening": {"consent": {"given": True}, "age": 60, "gender": "male"}, "assessment": {"symptoms": ["fatigue"], "conditions": []}}}
    first = sync("nurse", draft)[0]
    again = sync("nurse", draft)[0]
    assert first["status"] == "applied" and again["result"] == first["result"]
    no_consent = {**draft, "client_ref": "ref-0005-aaaa", "payload": {"screening": {"consent": {"given": False}, "age": 60, "gender": "male"}}}
    assert sync("nurse", no_consent)[0]["status"] == "rejected"
    assert sync("asha", {**draft, "client_ref": "ref-0006-aaaa"})[0]["status"] == "rejected"

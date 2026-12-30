"""The nine-stage timeline never claims a stage the record does not confirm, and dashboard counts match the lists."""
from app.core.clock import today


def _states(record):
    return {x["key"]: x["state"] for x in record["stages"]}


def test_stages_follow_recorded_events(api):
    s = api.register()
    assert _states(s) == {"registration": "done", "screening": "current", **{k: "pending" for k in ("ecg", "review", "approval", "booking", "echo", "result", "follow_up")}}

    s = api.submitted()
    path = f"/screenings/{s['id']}"
    assert _states(s)["ecg"] == "done" and _states(s)["review"] == "current" and _states(s)["approval"] == "pending"

    s = api.doctor.post(f"{path}/review", {"decision": "repeat_ecg", "notes": "Noisy signal"})
    assert _states(s)["ecg"] == "current" and _states(s)["review"] == "pending"
    api.nurse.post(f"{path}/ecg/demo", {"key": "flagged_a"}, 201)
    api.send(s["id"])

    s = api.doctor.post(f"{path}/review", {"decision": "approve_referral", "priority": "P2"})
    approval = next(x for x in s["stages"] if x["key"] == "approval")
    assert approval["state"] == "done" and approval["actor"] == "Dr. Arvind Raman" and approval["at"]
    assert _states(s)["booking"] == "current" and _states(s)["echo"] == "pending"

    ref = s["referral"]["id"]
    appointment = api.doctor.post(f"/referrals/{ref}/book", {"slot_id": api.slots(ref)[0]["id"]}, 201)["appointment"]
    s = api.doctor.get(path)
    assert _states(s)["booking"] == "done" and _states(s)["echo"] == "current" and _states(s)["result"] == "pending"
    api.doctor.post(f"/appointments/{appointment['id']}/cancel", {"reason": "Patient asked"})
    assert _states(api.doctor.get(path))["booking"] == "current"
    api.doctor.post(f"/referrals/{ref}/book", {"slot_id": api.slots(ref)[0]["id"]}, 201)

    # A saved draft is not an examination result.
    api.echo.put(f"/referrals/{ref}/result", {"exam_date": str(today()), "ef_percent": 35, "findings": "Reduced pumping", "interpretation": "low_ef"})
    assert _states(api.doctor.get(path))["echo"] == "current"
    api.echo.post(f"/referrals/{ref}/result/finalise")
    s = api.doctor.get(path)
    assert _states(s)["echo"] == "done" and _states(s)["result"] == "done" and _states(s)["follow_up"] == "current"


def test_stages_not_reached_are_never_done(api):
    s = api.submitted(ecg="normal_a") if "normal_a" in {f["key"] for f in api.nurse.get("/ecg/fixtures")["items"]} else api.submitted()
    path = f"/screenings/{s['id']}"
    s = api.doctor.post(f"{path}/review", {"decision": "normal_pathway", "override_reason": "No clinical concern today"})
    assert _states(s)["review"] == "done"
    assert {_states(s)[k] for k in ("approval", "booking", "echo", "result", "follow_up")} == {"not_needed"}
    s = api.register()
    api.nurse.post(f"/screenings/{s['id']}/red-flags", {"flags": ["acute_chest_pain"]})
    states = _states(api.doctor.get(f"/screenings/{s['id']}"))
    assert states["registration"] == "done" and states["screening"] == states["echo"] == "on_hold"


def test_dashboard_counts_match_the_lists(api):
    api.eligible()
    s = api.submitted()
    nurse = api.nurse.get("/dashboards/nurse")
    assert (nurse["started_today"], nurse["ecg_pending"], nurse["awaiting_review"], nurse["to_book"]) == (2, 1, 1, 0)
    assert nurse["activity"][0]["step"] == "Submitted to Medical Officer" and nurse["activity"][0]["code"] == s["code"] and len(nurse["activity"]) == 6
    assert not any("flag" in (e["step"] + str(e)).lower() for e in nurse["activity"])  # the nurse is never told the AI result
    doctor = api.doctor.get("/dashboards/doctor")
    assert (doctor["awaiting_review"], doctor["flagged"], doctor["approved_referrals"], doctor["results_returned"]) == (1, 1, 0, 0)

    ref = api.doctor.post(f"/screenings/{s['id']}/review", {"decision": "approve_referral", "priority": "P2"})["referral"]["id"]
    api.doctor.post(f"/referrals/{ref}/book", {"slot_id": api.slots(ref)[0]["id"]}, 201)
    doctor = api.doctor.get("/dashboards/doctor")
    assert (doctor["awaiting_review"], doctor["flagged"], doctor["approved_referrals"]) == (0, 0, 1)
    totals = api.admin.get("/analytics/overview")["totals"]
    assert (totals["referrals"], totals["booked"], totals["follow_ups"], totals["follow_ups_completed"]) == (1, 1, 1, 0)

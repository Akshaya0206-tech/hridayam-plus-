"""The nurse chooses the PHC for a visit and the doctor who receives it."""
import app.models as m
from app.core.clock import today


def _phc(api, name):
    return next(p for p in api.nurse.get("/screenings/phcs")["items"] if p["name"] == name)


def _doctor(db, name):
    return db.query(m.User).filter_by(name=name).one()


def _ready(api, **kw):
    s = api.eligible(**kw)
    return api.nurse.post(f"/screenings/{s['id']}/ecg/demo", {"key": "flagged_a"}, 201)


def test_only_the_chosen_doctor_is_notified(api, db):
    s = _ready(api)
    choices = api.nurse.get(f"/screenings/{s['id']}/doctors")["items"]
    assert [d["name"] for d in choices] == ["Dr. Arvind Raman", "Dr. Priya Raghavan", "Dr. Thomas George"]
    s = api.send(s["id"], doctor="Dr. Priya Raghavan")
    assert s["assigned_doctor"]["name"] == "Dr. Priya Raghavan"
    assert any(e["detail"] == "Sent to Dr. Priya Raghavan" for e in s["events"])
    chosen, other = api.login(_doctor(db, "Dr. Priya Raghavan").email), api.doctor
    assert chosen.get("/notifications")["total"] == 1 and other.get("/notifications")["total"] == 0
    assert chosen.get("/screenings?sent_to_me=true")["total"] == 1 and other.get("/screenings?sent_to_me=true")["total"] == 0
    assert chosen.get("/dashboards/doctor")["todo"] == 1
    board = other.get("/dashboards/doctor")
    assert board["todo"] == 0 and other.get("/dashboards/doctor?everyone=true")["todo"] == 1
    waiting = {d["name"]: d["waiting"] for d in api.nurse.get(f"/screenings/{s['id']}/doctors")["items"]}
    assert waiting["Dr. Priya Raghavan"] == 1 and waiting["Dr. Arvind Raman"] == 0
    # A colleague at the same PHC can still cover.
    assert other.post(f"/screenings/{s['id']}/review", {"decision": "normal_pathway", "override_reason": "Recent Echo was normal"})["status"] == "normal_pathway"
    assert other.get("/screenings?sent_to_me=true&part=finished")["total"] == 1  # and the patient is now theirs


def test_a_doctor_must_be_chosen_from_this_phc(api, db):
    s = _ready(api)
    path = f"/screenings/{s['id']}/submit"
    api.nurse.post(path, {}, 422)
    for wrong in ("Dr. Sundar Pillai", "Meena Selvaraj", "Dr. Farida Begum"):
        api.nurse.post(path, {"doctor_id": _doctor(db, wrong).id}, 422)
    away = _doctor(db, "Dr. Thomas George")
    away.is_active = False
    db.commit()
    assert len(api.nurse.get(f"/screenings/{s['id']}/doctors")["items"]) == 2
    api.nurse.post(path, {"doctor_id": away.id}, 422)
    assert api.nurse.get(f"/screenings/{s['id']}")["status"] == "ecg_recorded"


def test_case_is_not_stranded_if_the_doctor_leaves(api, db):
    s = _ready(api)
    api.send(s["id"], doctor="Dr. Thomas George")
    assert api.doctor.get("/screenings?sent_to_me=true")["total"] == 0
    _doctor(db, "Dr. Thomas George").is_active = False
    db.commit()
    assert api.doctor.get("/screenings?sent_to_me=true")["total"] == 1


def test_visit_at_another_phc(api, db):
    phc = _phc(api, "PHC Arasur")
    s = _ready(api, facility_id=phc["id"])
    assert s["facility"] == "PHC Arasur"
    assert api.nurse.get(f"/screenings/allowance?screening_id={s['id']}")["echo_facility"]
    s = api.send(s["id"], doctor="Dr. Sundar Pillai")
    there = api.login(_doctor(db, "Dr. Sundar Pillai").email)
    assert there.get(f"/patients/{s['patient']['id']}")["name"] == "Test Patient"
    api.doctor.get(f"/screenings/{s['id']}", 404)  # the doctor at the nurse's own PHC is not involved
    there.post(f"/screenings/{s['id']}/review", {"decision": "approve_referral", "priority": "P2"})
    # The registering nurse keeps this record and hears back, but sees nothing else from that PHC.
    assert any(s["code"] in n["title"] for n in api.nurse.get("/notifications")["items"])
    assert api.nurse.get(f"/screenings/{s['id']}")["referral"]
    local = api.login("nur02@staff.hridayam.demo")
    private = api.register(client=local)
    api.nurse.get(f"/screenings/{private['id']}", 404)
    api.nurse.get(f"/patients/{private['patient']['id']}", 404)


def test_existing_patient_seen_at_another_phc(api, db):
    first = api.register()
    phc = _phc(api, "PHC Arasur")
    s = _ready(api, patient_id=first["patient"]["id"], identity=None, facility_id=phc["id"])
    api.send(s["id"], doctor="Dr. Sundar Pillai")
    record = api.login(_doctor(db, "Dr. Sundar Pillai").email).get(f"/patients/{first['patient']['id']}")
    assert [x["id"] for x in record["screenings"]] == [s["id"]]  # not the visit at the other PHC


def test_phc_must_be_an_active_phc(api, db):
    chc = db.query(m.Facility).filter_by(type="CHC").first()
    closed = db.query(m.Facility).filter_by(name="PHC Sengadu").one()
    closed.is_active = False
    db.commit()
    assert "PHC Sengadu" not in {p["name"] for p in api.nurse.get("/screenings/phcs")["items"]}
    body = {"consent": {"given": True}, "age": 58, "gender": "female"}
    for facility_id in (chc.id, closed.id, "missing"):
        api.nurse.post("/screenings", {**body, "facility_id": facility_id}, 422)
    api.doctor.get("/screenings/phcs", 403)


def test_worklist_follows_the_patient(api, db):
    """Every step puts the patient in exactly one part of the doctor's list, and only their doctor hears about it."""
    colleague = api.login(_doctor(db, "Dr. Thomas George").email)

    def part():
        found = [p for p in ("todo", "waiting", "finished") if api.doctor.get(f"/screenings?sent_to_me=true&part={p}")["total"]]
        board = api.doctor.get("/dashboards/doctor")
        assert [p for p in ("todo", "waiting", "finished") if board[p]] == found
        return found

    assert part() == []
    s = _ready(api)
    assert api.nurse.get("/dashboards/nurse")["todo"] == 1
    path = f"/screenings/{s['id']}"
    api.send(s["id"])
    assert part() == ["todo"] and api.nurse.get("/dashboards/nurse")["waiting"] == 1
    ref = api.doctor.post(f"{path}/review", {"decision": "approve_referral", "priority": "P2"})["referral"]["id"]
    assert part() == ["todo"]  # Echo still to be booked
    api.doctor.post(f"/referrals/{ref}/book", {"slot_id": api.slots(ref)[0]["id"]}, 201)
    assert part() == ["waiting"]
    api.echo.put(f"/referrals/{ref}/result", {"exam_date": str(today()), "ef_percent": 35, "findings": "Reduced pumping", "interpretation": "low_ef"})
    api.echo.post(f"/referrals/{ref}/result/finalise")
    assert part() == ["todo"]
    api.doctor.post(f"{path}/treatment", {"treatment_started": True, "plan": "Treatment started, review in a week"})
    assert part() == ["waiting"]  # ASHA visit open
    task = next(t for t in api.asha.get("/follow-ups?status=open")["items"])
    api.asha.post(f"/follow-ups/{task['id']}/actions", {"action": "completed"})
    assert part() == ["todo"]  # ready to close
    api.doctor.post(f"{path}/close", {"reason": "Follow-up complete"})
    assert part() == ["finished"]
    assert colleague.get("/notifications")["total"] == 0


def test_emergency_reaches_every_doctor(api, db):
    s = api.register()
    api.nurse.post(f"/screenings/{s['id']}/red-flags", {"flags": ["acute_chest_pain"]})
    for name in ("Dr. Arvind Raman", "Dr. Priya Raghavan", "Dr. Thomas George"):
        doctor = api.login(_doctor(db, name).email)
        assert doctor.get("/notifications")["items"][0]["severity"] == "urgent"
        assert doctor.get("/screenings?sent_to_me=true&part=todo")["total"] == 1


def test_every_role_sees_the_journey_it_is_allowed_to(api):
    s = api.submitted()
    path = f"/screenings/{s['id']}"
    ref = api.doctor.post(f"{path}/review", {"decision": "approve_referral", "priority": "P2"})["referral"]["id"]
    api.doctor.post(f"/referrals/{ref}/book", {"slot_id": api.slots(ref)[0]["id"]}, 201)
    for role in (api.nurse, api.doctor, api.echo):
        journey = role.get(f"/patients/{s['patient']['id']}")["journeys"][0]
        assert journey["code"] == s["code"] and any(e["step"] == "Symptoms and risk factors collected" for e in journey["events"])

    task = api.asha.get("/follow-ups")["items"][0]
    events = api.asha.get(f"/follow-ups/{task['id']}")["journey"]["events"]
    steps = [e["step"] for e in events]
    assert steps[0] == "Patient visit at PHC" and "Echo appointment booked" in steps
    assert not any(word in step for step in steps for word in ("AI", "Symptoms", "Eligib", "Emergency"))
    assert {e["step"] for e in events if e["detail"]} == {"Echo appointment booked"}

    row = api.admin.get(f"/journeys?q={s['code']}")["items"][0]
    seen = api.admin.get(f"/journeys/{row['id']}")
    assert len(seen["events"]) > len(events) and not any(e["detail"] for e in seen["events"])
    assert "Test Patient" not in str(row) + str(seen) and "patient" not in seen
    assert api.admin.get("/audit-logs?action=journey.opened")["total"] == 1
    for role in (api.nurse, api.doctor, api.echo, api.asha):
        role.get("/journeys", 403)
        role.get(f"/journeys/{s['id']}", 403)

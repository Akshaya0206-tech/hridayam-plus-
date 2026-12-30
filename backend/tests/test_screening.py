import json

import pytest

from app.core.config import get_settings
from app.models import ConsentRecord, EcgRecording, Patient, Screening
from app.services.ecg.synthetic import generate
from seed.make_ecg_fixtures import as_csv, as_json

FIXTURES = get_settings().demo_data_dir / "ecg"


def test_nothing_is_saved_without_consent(api, db):
    r = api.nurse.post("/screenings", {"consent": {"given": False}, "age": 50, "gender": "male"}, 422)
    assert r["error"]["code"] == "consent_required"
    assert db.query(Patient).count() == db.query(Screening).count() == db.query(ConsentRecord).count() == 0


def test_under_18_is_excluded(api, db):
    r = api.nurse.post("/screenings", {"consent": {"given": True}, "age": 17, "gender": "male"}, 422)
    assert r["error"]["code"] == "under_age"
    assert db.query(Patient).count() == 0
    api.nurse.post("/screenings", {"consent": {"given": True}, "age": 18, "gender": "male"}, 201)


def test_identity_is_stored_apart_from_clinical_rows():
    columns = set(Patient.__table__.columns.keys()) | set(Screening.__table__.columns.keys())
    assert not columns & {"full_name", "name", "phone", "village", "address"}


def test_emergency_stops_routine_workflow(api):
    s = api.register()
    s = api.nurse.post(f"/screenings/{s['id']}/red-flags", {"flags": ["acute_chest_pain"]})
    assert s["status"] == "emergency" and s["referral"] is None
    for path in ("eligibility", "submit"):
        api.nurse.post(f"/screenings/{s['id']}/{path}", {"doctor_id": "any"}, 409)
    api.nurse.post(f"/screenings/{s['id']}/ecg/demo", {"key": "flagged_a"}, 409)
    api.doctor.post(f"/screenings/{s['id']}/review", {"decision": "approve_referral", "priority": "P1"}, 409)
    note = api.doctor.get("/notifications")["items"][0]
    assert note["severity"] == "urgent" and s["code"] in note["title"]
    assert api.doctor.get("/dashboards/doctor")["emergencies"] == 1
    assert api.admin.get("/audit-logs?action=emergency.raised")["total"] == 1
    assert api.echo.get("/referrals")["total"] == 0
    done = api.doctor.post(f"/screenings/{s['id']}/emergency/resolve", {"outcome": "resume", "action_taken": "Pain settled, ECG normal"})
    assert done["status"] == "draft" and done["red_flags_checked_at"] is None


def test_steps_cannot_be_skipped(api):
    s = api.register()
    api.nurse.post(f"/screenings/{s['id']}/eligibility", None, 409)  # red-flag check missing
    api.nurse.post(f"/screenings/{s['id']}/submit", {"doctor_id": "any"}, 409)
    api.nurse.post(f"/screenings/{s['id']}/ecg/demo", {"key": "flagged_a"}, 409)
    api.doctor.post(f"/screenings/{s['id']}/review", {"decision": "normal_pathway"}, 409)


def test_no_criteria_means_ineligible(api):
    s = api.eligible(symptoms=(), conditions=())
    assert s["status"] == "ineligible" and s["eligibility"]["code"] == "no_criteria"


@pytest.mark.parametrize("key,outcome,text", [
    ("flagged_a", "flagged", "Possible low-EF pattern identified. Requires Medical Officer review and appropriate confirmatory testing."),
    ("not_flagged_b", "not_flagged", "No low-EF pattern found by this tool. This does not rule out heart disease. Continue the normal clinical pathway when indicated."),
    ("poor_quality", "cannot_read", "Cannot read"),
])
def test_three_demo_outcomes(api, key, outcome, text):
    s = api.submitted(ecg=key)
    ai = api.doctor.get(f"/screenings/{s['id']}")["ecgs"][-1]["ai"]
    assert ai["outcome"] == outcome and ai["message"].startswith(text)
    assert ai["simulated"] and ai["model"]["version"] == "demo-fixture-1.0"
    nurse_view = s["ecgs"][-1]["ai"]
    assert nurse_view["outcome"] == ("cannot_read" if outcome == "cannot_read" else None)


def test_uploaded_copy_of_a_fixture_gives_the_same_result(api):
    s = api.eligible()
    api.nurse.upload(f"/screenings/{s['id']}/ecg", "renamed.csv", (FIXTURES / "flagged_b.csv").read_bytes())
    assert api.doctor.get(f"/screenings/{s['id']}")["ecgs"][0]["ai"]["outcome"] == "flagged"


def test_unknown_valid_ecg_never_gets_a_prediction(api):
    s = api.eligible()
    api.nurse.upload(f"/screenings/{s['id']}/ecg", "patient.json", as_json(generate(seed=987, wide_qrs=True)))
    ai = api.doctor.get(f"/screenings/{s['id']}")["ecgs"][0]["ai"]
    assert ai["status"] == "unavailable" and ai["outcome"] is None and "Clinical model unavailable" in ai["message"]
    # The doctor can still work with the case.
    api.send(s["id"])
    out = api.doctor.post(f"/screenings/{s['id']}/review", {"decision": "approve_referral", "priority": "P2"})
    assert out["status"] == "referral_approved" and not out["reviews"][0]["is_override"]


def _changed(**kw):
    data = json.loads(as_json(generate(seed=1)))
    data.update(kw)
    return json.dumps(data)


@pytest.mark.parametrize("name,content,status,words", [
    ("ecg.pdf", b"%PDF-1.7", 415, "photo or PDF"), ("ecg.jpg", b"\xff\xd8\xff", 415, "photo or PDF"),
    ("ecg.json", b"%PDF-1.7", 415, "photo or PDF"), ("ecg.exe", b"MZ", 415, "CSV or JSON"), ("ecg.json", b"{broken", 422, "damaged"),
    ("ecg.json", (FIXTURES / "invalid_missing_leads.json").read_bytes(), 422, "V4, V5, V6"),
    ("ecg.json", _changed(sampling_rate=None), 422, "sampling rate"), ("ecg.json", _changed(sampling_rate=77), 422, "Sampling rate"),
    ("ecg.json", _changed(unit="V"), 422, "mV"), ("ecg.json", as_json(generate(seed=1, seconds=4)), 422, "8 to 60 seconds"),
    ("ecg.csv", as_csv(generate(seed=1)).replace("0.0", "x", 1), 422, ""), ("ecg.csv", "", 422, "no ECG samples"),
])
def test_ecg_format_validation(api, db, name, content, status, words):
    s = api.eligible()
    r = api.nurse.upload(f"/screenings/{s['id']}/ecg", name, content, status)
    assert words in r["error"]["message"]
    assert db.query(EcgRecording).count() == 0


def test_file_size_limit(api):
    s = api.eligible()
    api.nurse.upload(f"/screenings/{s['id']}/ecg", "big.csv", b"1" * (5 * 1024 * 1024 + 1), 413)


def test_waveform_has_12_leads(api):
    s = api.submitted()
    w = api.doctor.get(f"/ecg/recordings/{s['ecgs'][0]['id']}/waveform")
    assert len(w["leads"]) == 12 and len(w["leads"]["V1"]) == 2500


def test_repeat_ecg_loop(api):
    s = api.submitted(ecg="poor_quality")
    s = api.doctor.post(f"/screenings/{s['id']}/review", {"decision": "repeat_ecg", "notes": "Leads off"})
    assert s["status"] == "repeat_ecg"
    api.nurse.post(f"/screenings/{s['id']}/ecg/demo", {"key": "not_flagged_a"}, 201)
    s = api.send(s["id"])
    assert s["status"] == "awaiting_review" and [e["sequence"] for e in s["ecgs"]] == [1, 2]


def test_ai_pause_keeps_clinical_care_running(api):
    phc = api.nurse.get("/auth/me")["facilities"][0]["id"]
    api.admin.post(f"/facilities/{phc}/ai", {"enabled": False, "reason": ""}, 422)
    api.nurse.post(f"/facilities/{phc}/ai", {"enabled": False, "reason": "Not allowed"}, 403)
    api.admin.post(f"/facilities/{phc}/ai", {"enabled": False, "reason": "High quality rejection rate"})
    s = api.referred()
    assert s["ecgs"][0]["ai"]["status"] == "paused" and s["status"] == "referral_approved"
    log = api.admin.get("/audit-logs?action=ai.paused")["items"][0]
    assert log["detail"]["reason"] == "High quality rejection rate"
    api.admin.post(f"/facilities/{phc}/ai", {"enabled": True, "reason": "Device replaced"})
    t = api.submitted()
    assert api.doctor.get(f"/screenings/{t['id']}")["ecgs"][0]["ai"]["outcome"] == "flagged"


def test_onnx_adapter_runs_a_model_and_fails_safely(tmp_path):
    from app.services.ecg.adapters import OnnxAdapter

    assert OnnxAdapter(None, None).predict(generate(seed=1)).outcome is None
    onnx = pytest.importorskip("onnx")
    from onnx import TensorProto, helper

    graph = helper.make_graph(
        [helper.make_node("ReduceMax", ["ecg"], ["score"], keepdims=0)], "toy",
        [helper.make_tensor_value_info("ecg", TensorProto.FLOAT, [1, 12, 1000])], [helper.make_tensor_value_info("score", TensorProto.FLOAT, [])])
    model = helper.make_model(graph, opset_imports=[helper.make_opsetid("", 17)], ir_version=9)
    onnx.save(model, tmp_path / "m.onnx")
    config = {"name": "Toy", "version": "toy-1", "sampling_rate": 100, "seconds": 10, "layout": "NCL", "threshold": 0.5,
              "lead_order": ["I", "II", "III", "aVR", "aVL", "aVF", "V1", "V2", "V3", "V4", "V5", "V6"]}
    (tmp_path / "c.json").write_text(json.dumps(config))
    adapter = OnnxAdapter(tmp_path / "m.onnx", tmp_path / "c.json")
    assert adapter.info().available and adapter.info().input_shape == [1, 12, 1000] and not adapter.info().is_demo
    assert adapter.predict(generate(seed=1)).outcome == "flagged"
    (tmp_path / "c.json").write_text(json.dumps({**config, "threshold": 99}))
    assert OnnxAdapter(tmp_path / "m.onnx", tmp_path / "c.json").predict(generate(seed=1)).outcome == "not_flagged"


def test_withdrawal_releases_the_slot_and_tasks(api):
    ref = api.booked()
    s = api.nurse.post(f"/screenings/{ref['screening_id']}/withdraw", {"reason": "Moved away"})
    assert s["status"] == "withdrawn" and s["consent"]["withdrawn_at"] and s["referral"]["status"] == "cancelled"
    assert api.asha.get("/follow-ups?status=open")["items"] == []
    other = api.referred()["referral"]["id"]
    assert ref["appointment"]["slot_id"] in [x["id"] for x in api.slots(other)]


def test_opening_a_record_survives_a_write_from_another_request(api):
    """Regression: a half-read query made SQLite reject the audit entry when another request had just written."""
    import sqlite3

    from sqlalchemy import event

    from app.database.session import engine
    from app.models import AuditLog

    patient_id = api.register()["patient"]["id"]

    def other_request_writes(*_):
        other = sqlite3.connect(engine.url.database, timeout=1)
        other.execute("UPDATE users SET name = name || '.'")
        other.commit()
        other.close()

    event.listen(AuditLog, "before_insert", other_request_writes)
    try:
        api.nurse.get(f"/patients/{patient_id}")
    finally:
        event.remove(AuditLog, "before_insert", other_request_writes)

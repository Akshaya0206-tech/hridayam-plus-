import pytest

from app.models import AppointmentSlot, CapacityPolicy
from app.services.capacity import costs, simulator
from app.services.capacity.engine import allowance
from app.services.guidelines.service import NOT_FOUND

BASE = dict(total_slots=100, booked=10, backlog=2, phcs=3, working_days=12, symptomatic_per_phc=5, flag_rate=0.193, audit_reserve=0.08, maximum=3)


def test_allowance_shrinks_with_demand_and_never_goes_negative():
    roomy = allowance(**{**BASE, "total_slots": 200})
    busy = allowance(**{**BASE, "booked": 40})
    over = allowance(**{**BASE, "booked": 95})
    assert roomy["allowance_per_phc"] == 3 and 0 < busy["allowance_per_phc"] < 3
    assert over["allowance_per_phc"] == 0 and over["shortage"] > 0
    assert allowance(**{**BASE, "total_slots": 0, "working_days": 0})["allowance_per_phc"] == 0


def test_symptomatic_patients_are_never_limited(api, db):
    db.query(CapacityPolicy).first().max_additional_per_phc = 0
    db.commit()
    assert api.nurse.get("/screenings/allowance")["remaining"] == 0
    blocked = api.eligible(symptoms=(), conditions=("diabetes",))
    assert blocked["status"] == "ineligible" and blocked["eligibility"]["code"] == "allowance_used"
    for _ in range(5):
        s = api.eligible(symptoms=("fatigue",))
        assert s["status"] == "eligible" and s["eligibility"]["capacity_applied"] is False


def test_allowance_counts_down_during_the_day(api):
    start = api.nurse.get("/screenings/allowance")
    assert start["remaining"] == start["allowance"] == 3
    for left in (2, 1, 0):
        assert api.eligible(symptoms=(), conditions=("hypertension",))["category"] == "high_risk"
        assert api.nurse.get("/screenings/allowance")["remaining"] == left
    assert api.eligible(symptoms=(), conditions=("hypertension",))["eligibility"]["code"] == "allowance_used"


def test_allowance_is_right_before_any_slot_exists(api, db):
    db.query(AppointmentSlot).delete()
    db.commit()
    assert api.nurse.get("/screenings/allowance")["allowance"] == 3


def test_shortage_warns_admin_and_lowers_allowance(api):
    site = next(f for f in api.admin.get("/facilities?type=DH")["items"] if "Maruthampettai" in f["name"])
    api.admin.put(f"/facilities/{site['id']}/echo-service", {"daily_slots": 1, "slot_minutes": 30})
    assert api.nurse.get("/screenings/allowance")["allowance"] == 0
    assert any("Capacity warning" in n["title"] for n in api.admin.get("/notifications")["items"])
    assert api.eligible()["status"] == "eligible"


def test_simulator_matches_the_proposal_baseline():
    r = simulator.simulate(**simulator.BASELINE)
    assert (r["screened"], r["flagged"], r["echo_demand"], r["shortage"]) == (8000, 1543, 1672, 0)
    assert r["true_positives"] + r["false_positives"] + r["false_negatives"] + r["true_negatives"] == 8000
    assert simulator.simulate(**{**simulator.BASELINE, "echo_capacity": 1000})["shortage"] == 672


def test_simulator_api_validates(api):
    assert api.admin.post("/capacity/simulator", simulator.BASELINE)["simulated"] is True
    api.admin.post("/capacity/simulator", {**simulator.BASELINE, "sensitivity": 1.5}, 422)
    api.doctor.post("/capacity/simulator", simulator.BASELINE, 403)


def test_cost_defaults_add_up_to_the_proposal():
    assert costs.calculate(costs.DEFAULTS)["total_crore"] == costs.PROPOSED_ANNUAL_CRORE


def test_analytics_follow_real_activity(api):
    before = api.admin.get("/analytics/overview")["totals"]
    api.booked()
    api.submitted("not_flagged_a")
    after = api.admin.get("/analytics/overview")["totals"]
    assert (before["screened"], after["screened"], after["flagged"], after["referrals"]) == (0, 2, 1, 1)
    assert api.admin.get("/analytics/overview?gender=male")["totals"]["screened"] == 0
    assert api.admin.get("/analytics/screening?age_group=40-59")["totals"]["screened"] == 2
    text = str(api.admin.get("/analytics/screening")) + str(api.admin.get("/monitoring"))
    assert "Test Patient" not in text and "6000000999" not in text
    csv = api.admin.raw("GET", "/reports/screening-by-phc.csv").text
    assert "PHC Poonthottam,2,1,1" in csv and "Demonstration prototype" in csv


def test_monitoring_raises_one_alert_per_breach(api):
    for _ in range(11):
        api.submitted("poor_quality")
    alerts = [a for a in api.admin.get("/monitoring")["alerts"] if a["metric"] == "ECG quality rejection rate"]
    assert {a["scope"] for a in alerts} == {"Programme", "PHC Poonthottam"}
    titles = [n["title"] for n in api.admin.get("/notifications?page_size=100")["items"]]
    assert titles.count("AI monitoring alert: PHC Poonthottam") == 1


def test_guidelines_cite_or_say_not_found(api):
    hit = api.doctor.post("/guidelines/search", {"query": "What does ejection fraction mean?"})
    assert hit["found"] and hit["passages"][0]["document"] == "Hridayam Pulse Project Glossary" and hit["passages"][0]["page"] == 1
    miss = api.doctor.post("/guidelines/search", {"query": "carvedilol starting dose for elderly"})
    assert not miss["found"] and miss["message"] == NOT_FOUND and miss["passages"] == []
    r = api.doctor.post("/guidelines/search", {"query": "Should HP-0412 get an Echo?"}, 422)
    assert r["error"]["code"] == "patient_identifier_in_query"
    api.nurse.post("/guidelines/search", {"query": "ejection fraction"}, 403)
    draft = api.doctor.post("/guidelines/draft-referral-note", {"age": 58, "gender": "female", "conditions": ["Diabetes"]})["draft"]
    assert "DRAFT FOR DOCTOR REVIEW" in draft


def test_guideline_service_is_separate_from_clinical_code():
    from pathlib import Path

    import app.services.guidelines.service as g

    source = Path(g.__file__).read_text(encoding="utf-8")
    assert "services.ecg" not in source and "Screening" not in source and "Patient" not in source


def test_admin_uploads_official_guideline(api):
    form = {"title": "Sample guideline", "publisher": "Ministry", "source_url": "https://example.org/g.txt"}
    send = lambda data: api.admin.raw("POST", "/guidelines/documents", data=data, files={"file": ("g.txt", b"Intro\x0cZebra protocol text on page two.")})  # noqa: E731
    assert send(form).status_code == 422  # not confirmed as official
    assert send({**form, "confirm_official": "true"}).status_code == 201
    hit = api.doctor.post("/guidelines/search", {"query": "zebra protocol"})["passages"][0]
    assert hit["page"] == 2 and hit["document"] == "Sample guideline"


def test_facility_management(api):
    d = api.admin.get("/districts")["items"][0]["id"]
    f = api.admin.post("/facilities", {"name": "PHC New", "code": "PHC-99", "type": "PHC", "district_id": d}, 201)
    echo = api.admin.get("/facilities?type=DH")["items"][0]["echo"]["id"]
    assert api.admin.put(f"/facilities/{f['id']}/echo-links", {"echo_facility_ids": [echo]})["echo_links"][0]["rank"] == 1
    api.admin.patch(f"/facilities/{f['id']}", {"opens_at": "17:00"}, 422)
    api.admin.put(f"/facilities/{f['id']}/echo-service", {"daily_slots": 5}, 422)


def test_integrations_are_labelled_as_mock(api):
    items = api.admin.get("/integrations")["items"]
    assert len(items) == 6 and all(i["mode"] == "mock" and not i["connected"] for i in items)


def test_migration_matches_models(template):
    from alembic.autogenerate import compare_metadata
    from alembic.migration import MigrationContext

    from app.database.base import Base
    from app.database.session import engine

    with engine.connect() as c:
        assert compare_metadata(MigrationContext.configure(c), Base.metadata) == []


@pytest.mark.parametrize("seconds", [0])
def test_openapi_docs_are_served(api, seconds):
    assert api.client.get("/api/docs").status_code == 200

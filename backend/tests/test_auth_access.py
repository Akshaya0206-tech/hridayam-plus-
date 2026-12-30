import pytest

from app.core import config
from app.core.clock import now
from app.models import AuditLog, User
from app.security import auth
from tests.conftest import PASSWORD, ROLES


@pytest.mark.parametrize("name,role", ROLES.items())
def test_all_five_roles_can_sign_in(api, name, role):
    me = getattr(api, name).get("/auth/me")
    assert me["role"] == role


def test_staff_id_login_and_wrong_password(api):
    ok = api.client.post("/api/v1/auth/login", json={"identifier": "demo-1", "password": PASSWORD})
    assert ok.status_code == 200
    bad = api.client.post("/api/v1/auth/login", json={"identifier": "nurse@hridayam.demo", "password": "wrong"})
    assert bad.status_code == 401 and bad.json()["error"]["code"] == "invalid_credentials"


def test_repeated_failures_are_throttled(api):
    for _ in range(8):
        api.client.post("/api/v1/auth/login", json={"identifier": "nurse@hridayam.demo", "password": "wrong"})
    r = api.client.post("/api/v1/auth/login", json={"identifier": "nurse@hridayam.demo", "password": PASSWORD})
    assert r.status_code == 429


def test_password_is_hashed(api, db):
    assert all(u.password_hash.startswith("$2") and PASSWORD not in u.password_hash for u in db.query(User))


def test_logout_revokes_token_and_expired_token_is_refused(api, db, monkeypatch):
    api.nurse.post("/auth/logout")
    assert api.nurse.get("/auth/me", 401)["error"]["code"] == "unauthorised"
    monkeypatch.setattr(config.get_settings(), "access_token_minutes", -1)
    token, _ = auth.create_token(db.query(User).first())
    r = api.client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert r.status_code == 401 and r.json()["error"]["code"] == "session_expired"


def test_every_api_route_needs_a_token(api):
    open_paths = {"/api/v1/auth/login", "/api/v1/auth/demo-login", "/api/v1/auth/demo-accounts", "/api/v1/health"}
    schema = api.client.get("/api/openapi.json").json()
    checked = 0
    for path, methods in schema["paths"].items():
        if path in open_paths:
            continue
        for method in methods:
            r = api.client.request(method.upper(), path.replace("{", "").replace("}", ""))
            assert r.status_code == 401, f"{method} {path} answered {r.status_code}"
            checked += 1
    assert checked > 60


@pytest.mark.parametrize("role,method,path", [
    ("nurse", "get", "/users"), ("nurse", "get", "/analytics/overview"), ("doctor", "get", "/audit-logs"),
    ("echo", "get", "/emergencies"), ("asha", "get", "/screenings"), ("asha", "get", "/patients"), ("asha", "get", "/referrals"),
    ("admin", "get", "/screenings"), ("admin", "get", "/patients"), ("admin", "get", "/referrals"), ("admin", "get", "/follow-ups"),
    ("asha", "get", "/dashboards/doctor"), ("nurse", "get", "/dashboards/admin-none"),
])
def test_roles_cannot_open_other_dashboards(api, role, method, path):
    r = getattr(api, role).raw(method, path)
    assert r.status_code == (404 if path.endswith("none") else 403)


def test_facility_level_isolation(api):
    s = api.booked()
    other_nurse, other_doctor = api.login("nur02@staff.hridayam.demo"), api.login("mo02@staff.hridayam.demo")
    other_nurse.get(f"/screenings/{s['screening_id']}", 404)
    other_doctor.get(f"/patients/{s['patient']['id']}", 404)
    other_doctor.post(f"/screenings/{s['screening_id']}/treatment", {"treatment_started": True, "plan": "Not my patient"}, 404)
    api.login("echo02@staff.hridayam.demo").get(f"/referrals/{s['id']}", 404)
    task = api.asha.get("/follow-ups")["items"][0]
    api.login("asha02@staff.hridayam.demo").get(f"/follow-ups/{task['id']}", 404)


def test_users_cannot_change_their_own_role(api):
    assert api.nurse.raw("PATCH", "/auth/me", json={"language": "ta", "role": "programme_officer"}).status_code == 422
    assert api.nurse.patch("/auth/me", {"language": "ta"})["language"] == "ta"


def test_demo_access_is_off_in_production(api, monkeypatch):
    token = api.nurse
    monkeypatch.setattr(config.get_settings(), "environment", "production")
    assert api.client.get("/api/v1/auth/demo-accounts").status_code == 404
    assert api.client.post("/api/v1/auth/demo-login", json={"email": "nurse@hridayam.demo"}).status_code == 404
    assert api.client.post("/api/v1/auth/login", json={"identifier": "nurse@hridayam.demo", "password": PASSWORD}).status_code == 401
    token.get("/auth/me", 401)


def test_production_needs_a_private_secret():
    with pytest.raises(ValueError):
        config.Settings(environment="production", secret_key=config.DEV_SECRET)


def test_audit_log_records_actions_and_cannot_be_changed(api, db):
    s = api.submitted()
    actions = {a.action for a in db.query(AuditLog)}
    assert {"auth.login", "screening.created", "ecg.recorded", "screening.submitted"} <= actions
    assert api.admin.get("/audit-logs?action=screening.submitted")["items"][0]["entity_id"] == s["id"]
    entry = db.query(AuditLog).first()
    entry.actor = "Someone else"
    with pytest.raises(RuntimeError, match="append-only"):
        db.commit()
    db.rollback()
    from sqlalchemy import text
    from sqlalchemy.exc import DatabaseError

    for sql in ("DELETE FROM audit_logs", "UPDATE audit_logs SET actor='x'"):
        with pytest.raises(DatabaseError, match="append-only"):
            db.execute(text(sql))
        db.rollback()


def test_user_management_rules(api):
    phc = api.admin.get("/facilities?type=PHC")["items"][0]["id"]
    chc = api.admin.get("/facilities?type=CHC")["items"][0]["id"]
    new = {"name": "New Nurse", "email": "New.Nurse@example.org", "staff_id": "n-900", "role": "nurse", "password": "long-password-1", "facility_ids": [phc]}
    created = api.admin.post("/users", new, 201)
    assert created["email"] == "new.nurse@example.org" and created["staff_id"] == "N-900"
    api.admin.post("/users", new, 409)
    api.admin.post("/users", {**new, "email": "b@example.org", "staff_id": "N-901", "facility_ids": [chc]}, 422)
    api.admin.patch(f"/users/{created['id']}", {"is_active": False})
    r = api.client.post("/api/v1/auth/login", json={"identifier": "new.nurse@example.org", "password": "long-password-1"})
    assert r.status_code == 401
    assert now()

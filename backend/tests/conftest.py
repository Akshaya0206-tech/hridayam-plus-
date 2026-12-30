"""Each test gets a fresh copy of a migrated database holding the fictional network (no patients)."""
import os
import shutil
import sqlite3
import tempfile
from datetime import datetime, time, timedelta
from pathlib import Path

TMP = Path(tempfile.mkdtemp(prefix="hridayam-tests-"))
os.environ.update(
    HP_ENVIRONMENT="test", HP_DATABASE_URL=f"sqlite:///{(TMP / 'test.db').as_posix()}", HP_STORAGE_DIR=str(TMP / "storage"),
    HP_BCRYPT_ROUNDS="4", HP_SECRET_KEY="test-secret-key-that-is-long-enough-000", HP_INFERENCE_ADAPTER="demo",
)

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import select  # noqa: E402

import app.models as m  # noqa: E402
from app.core import clock  # noqa: E402
from app.database.session import SessionLocal, engine  # noqa: E402
from app.database.setup import migrate  # noqa: E402
from app.main import app  # noqa: E402
from app.security.auth import throttle  # noqa: E402
from app.services.capacity.slots import ensure_slots  # noqa: E402
from seed.seed import Seeder  # noqa: E402

PASSWORD = "Hridayam@123"
ROLES = {"nurse": "nurse", "doctor": "medical_officer", "echo": "echo_doctor", "asha": "asha", "admin": "programme_officer"}


def pytest_sessionfinish():
    engine.dispose()
    shutil.rmtree(TMP, ignore_errors=True)


@pytest.fixture(scope="session")
def template():
    migrate()
    with SessionLocal() as db:
        seeder = Seeder(db)
        seeder.build_network()
        for echo in seeder.echos.values():
            ensure_slots(db, echo)
        db.commit()
    snapshot = sqlite3.connect(":memory:", check_same_thread=False)
    _copy_into(snapshot, source=True)
    return snapshot


def _copy_into(snapshot, source=False):
    """SQLite's own backup API, so no file is deleted while Windows still holds it."""
    engine.dispose()
    live = sqlite3.connect(TMP / "test.db", timeout=20)
    live.backup(snapshot) if source else snapshot.backup(live)
    live.close()


@pytest.fixture
def api(template):
    _copy_into(template)
    throttle._failures.clear()
    with TestClient(app) as client:
        yield Api(client)


@pytest.fixture
def db(api):
    with SessionLocal() as session:
        yield session


class Api:
    """Small helper: `api.nurse.post(path, json)` signs in as that demo role."""

    def __init__(self, client):
        self.client, self.sessions = client, {}

    def __getattr__(self, role):
        return self.login(f"{role}@hridayam.demo")

    def login(self, email):
        if email not in self.sessions:
            r = self.client.post("/api/v1/auth/login", json={"identifier": email, "password": PASSWORD})
            assert r.status_code == 200, r.text
            self.sessions[email] = As(self.client, r.json()["access_token"])
        return self.sessions[email]

    # ---- workflow shortcuts ----
    def register(self, symptoms=("breathless_activity",), conditions=("diabetes",), age=58, client=None, **extra):
        nurse = client or self.nurse
        s = nurse.post("/screenings", {"consent": {"given": True}, "age": age, "gender": "female", "identity": {"full_name": "Test Patient", "phone": "6000000999"}, **extra}, 201)
        return nurse.put(f"/screenings/{s['id']}/assessment", {"symptoms": list(symptoms), "conditions": list(conditions)})

    def eligible(self, client=None, **kw):
        nurse = client or self.nurse
        s = self.register(client=client, **kw)
        nurse.post(f"/screenings/{s['id']}/red-flags", {"flags": []})
        return nurse.post(f"/screenings/{s['id']}/eligibility")

    def submitted(self, ecg="flagged_a", client=None, **kw):
        nurse = client or self.nurse
        s = self.eligible(client=client, **kw)
        nurse.post(f"/screenings/{s['id']}/ecg/demo", {"key": ecg}, 201)
        return self.send(s["id"], nurse)

    def send(self, screening_id, client=None, doctor="Dr. Arvind Raman"):
        """Submit to a named doctor, or to the first one listed."""
        nurse = client or self.nurse
        listed = nurse.get(f"/screenings/{screening_id}/doctors")["items"]
        chosen = next((d for d in listed if d["name"] == doctor), listed[0])
        return nurse.post(f"/screenings/{screening_id}/submit", {"doctor_id": chosen["id"]})

    def referred(self, priority="P2", **kw):
        s = self.submitted(**kw)
        return self.doctor.post(f"/screenings/{s['id']}/review", {"decision": "approve_referral", "priority": priority})

    def slots(self, referral_id, client=None):
        out = (client or self.doctor).get(f"/referrals/{referral_id}/slots")
        return [s for f in out["facilities"][:1] for s in f["slots"]]

    def booked(self, index=0, **kw):
        s = self.referred(**kw)
        ref = s["referral"]["id"]
        return self.doctor.post(f"/referrals/{ref}/book", {"slot_id": self.slots(ref)[index]["id"]}, 201)


class As:
    def __init__(self, client, token):
        self.client, self.headers = client, {"Authorization": f"Bearer {token}"}

    def raw(self, method, path, **kw):
        return self.client.request(method, f"/api/v1{path}", headers=self.headers, **kw)

    def _call(self, method, path, body, status):
        r = self.raw(method, path, **({"json": body} if body is not None else {}))
        assert r.status_code == status, f"{method} {path}: {r.status_code} {r.text}"
        return r.json()

    def get(self, path, status=200):
        return self._call("GET", path, None, status)

    def post(self, path, body=None, status=200):
        return self._call("POST", path, body, status)

    def put(self, path, body, status=200):
        return self._call("PUT", path, body, status)

    def patch(self, path, body, status=200):
        return self._call("PATCH", path, body, status)

    def upload(self, path, name, content, status=201):
        r = self.raw("POST", path, files={"file": (name, content)})
        assert r.status_code == status, r.text
        return r.json()


def move_slot_to_past(db, appointment_id):
    """Pretend the appointment time has gone by."""
    a = db.get(m.Appointment, appointment_id)
    slot = db.get(m.AppointmentSlot, a.slot_id)
    slot.starts_at = datetime.combine(clock.today() - timedelta(days=1), time(9, 7))
    slot.ends_at = slot.starts_at + timedelta(minutes=30)
    db.commit()


def user(db, email):
    return db.scalar(select(m.User).where(m.User.email == email))

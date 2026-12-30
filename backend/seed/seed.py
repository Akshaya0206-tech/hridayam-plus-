"""Builds the demonstration database.

    python -m seed.seed            create it if empty
    python -m seed.seed --reset    wipe and rebuild

Patients are pushed through the same services the application uses, at past
dates, so the seeded records obey every workflow rule.
"""
import argparse
import random
import sys
from datetime import date, datetime, time, timedelta

from sqlalchemy import select

import app.models as m
from app.core.clock import at, now, today
from app.core.config import get_settings
from app.database.base import Base
from app.database.session import SessionLocal, engine
from app.database.setup import migrate
from app.schemas.inputs import AssessmentIn, EchoResultIn, ScreeningIn, TreatmentIn
from app.security.auth import hash_password
from app.security.roles import ROLE_NAMES
from app.services import follow_up
from app.services.capacity.engine import policy_for, review_capacity
from app.services.capacity.slots import ensure_slots
from app.services.ecg import service as ecg_service
from app.services.governance.monitoring import evaluate
from app.services.guidelines.service import split_passages
from app.services.referrals import results, review, scheduling
from app.services.screening import intake
from seed import network as net

FIRST_CODE = 313  # so that the hundredth patient, Lakshmi, is HP-0412


def ensure_roles(db) -> None:
    for code, name in ROLE_NAMES.items():
        if not db.get(m.Role, code):
            db.add(m.Role(code=code, name=name))
    db.flush()


def load_guides(db) -> None:
    """Internal application documents only. Official guidelines are uploaded by a Programme Officer."""
    for path in sorted((get_settings().demo_data_dir / "guidelines").glob("*.md")):
        _, head, body = path.read_text(encoding="utf-8").split("---\n", 2)
        meta = dict(line.split(": ", 1) for line in head.strip().splitlines())
        doc = m.GuidelineDocument(title=meta["title"], publisher=meta["publisher"], kind=meta["kind"], is_verified=True)
        for block in body.split("# Page ")[1:]:
            first, _, text = block.partition("\n")
            number, _, heading = first.partition(": ")
            for passage in split_passages(int(number), text):
                passage.heading = heading
                doc.passages.append(passage)
            doc.page_count = int(number)
        db.add(doc)


def add_extra_doctors(db) -> int:
    """Gives each demo PHC a choice of doctors. Also run on existing demo databases, so it skips anyone already there."""
    phcs = {f.name: f for f in db.scalars(select(m.Facility).where(m.Facility.type == "PHC")).all()}
    known = set(db.scalars(select(m.User.staff_id)).all())
    shared_hash, added = None, 0
    for i, ((phc, *_), doctors) in enumerate(zip(net.PHCS, net.EXTRA_DOCTORS, strict=True), 1):
        for tag, name in zip("BC", doctors, strict=True):
            staff_id = f"MO-{i:02d}{tag}"
            if phc not in phcs or staff_id in known:
                continue
            shared_hash = shared_hash or hash_password(get_settings().demo_password)
            db.add(m.User(email=f"mo{i:02d}{tag.lower()}@staff.hridayam.demo", staff_id=staff_id, name=name, role_code="medical_officer",
                          password_hash=shared_hash, is_demo=True, assignments=[m.FacilityAssignment(facility_id=phcs[phc].id)]))
            added += 1
    db.flush()
    return added


class Seeder:
    def __init__(self, db):
        self.db, self.rng = db, random.Random(412)
        self.staff: dict[tuple[str, str], list[m.User]] = {}
        self.phcs: list[m.Facility] = []
        self.echos: dict[int, m.EchoFacility] = {}
        self.count = 0

    # ---- network -------------------------------------------------------------
    def build_network(self):
        db = self.db
        ensure_roles(db)
        policy_for(db, None)
        districts = [m.District(name=n, code=c) for n, c in net.DISTRICTS]
        db.add_all(districts)
        db.flush()
        hospitals = []
        for i, (name, kind, d, echo) in enumerate(net.HOSPITALS):
            f = m.Facility(name=name, code=f"{kind}-{i + 1:02d}", type=kind, district_id=districts[d].id, address=f"Hospital Road, {net.DISTRICTS[d][0]}", closes_at="17:00")
            db.add(f)
            db.flush()
            hospitals.append(f)
            if echo:
                self.echos[i] = m.EchoFacility(facility_id=f.id, daily_slots=echo[0], slot_minutes=echo[1])
                db.add(self.echos[i])
        db.flush()
        for i, (name, d, links, device) in enumerate(net.PHCS):
            f = m.Facility(name=name, code=f"PHC-{i + 1:02d}", type="PHC", district_id=districts[d].id, address=f"Main Street, {name[4:]}", ecg_device=device)
            db.add(f)
            db.flush()
            for rank, h in enumerate(links, 1):
                f.echo_links.append(m.FacilityEchoLink(phc_id=f.id, echo_facility_id=self.echos[h].id, rank=rank))
            self.phcs.append(f)
        db.flush()

        shared_hash = hash_password(get_settings().demo_password)
        names = iter(net.STAFF_NAMES)

        def add(role, facility, staff_id, email, name):
            u = m.User(email=email, staff_id=staff_id, name=name, role_code=role, password_hash=shared_hash, is_demo=True)
            db.add(u)
            db.flush()
            if facility:
                db.add(m.FacilityAssignment(user_id=u.id, facility_id=facility.id))
                self.staff.setdefault((role, facility.id), []).append(u)
            return u

        home = {"nurse": self.phcs[0], "medical_officer": self.phcs[0], "echo_doctor": hospitals[0], "asha": self.phcs[0]}
        for staff_id, email, name, role in net.FEATURED:
            add(role, home.get(role), staff_id, email, name)
        for i, f in enumerate(self.phcs[1:], 2):
            for role, tag in (("nurse", "NUR"), ("medical_officer", "MO"), ("asha", "ASHA")):
                name = next(names)
                add(role, f, f"{tag}-{i:02d}", f"{tag.lower()}{i:02d}@staff.hridayam.demo", f"Dr. {name}" if role == "medical_officer" else name)
        for n, i in enumerate((2, 4, 5), 2):
            add("echo_doctor", hospitals[i], f"ECHO-{n:02d}", f"echo{n:02d}@staff.hridayam.demo", f"Dr. {next(names)}")
        add_extra_doctors(db)
        load_guides(db)
        db.commit()

    # ---- patients --------------------------------------------------------------
    def who(self, role, facility):
        return self.staff[(role, facility.id)][0]

    def register(self, phc, *, conditions, symptoms, age=None, gender=None, name=None, notes=None):
        r = self.rng
        gender = gender or r.choice(["female", "male"])
        name = name or f"{r.choice(net.FEMALE if gender == 'female' else net.MALE)} {r.choice(net.INITIALS)}."
        self.count += 1
        body = ScreeningIn(
            consent={"given": True, "method": r.choice(["verbal", "written", "thumbprint"])}, age=age or r.randint(41, 79), gender=gender,
            identity={"full_name": name, "phone": f"6000000{self.count:03d}", "village": r.choice(net.VILLAGES), "preferred_language": "ta"},
        )
        s = intake.create(self.db, body, self.who("nurse", phc))
        if self.count == 1:
            s.code = f"HP-{FIRST_CODE:04d}"
        intake.save_assessment(self.db, s, AssessmentIn(conditions=conditions, symptoms=symptoms, history_notes=notes, np_ncd_registered="diabetes" in conditions), self.who("nurse", phc))
        self.db.flush()
        self.db.refresh(s)
        return s

    def attach(self, s, key):
        from app.api.screenings import _attach

        name, ecg = ecg_service.read_fixture(key)
        self.db.refresh(s)
        _attach(self.db, s, self.who("nurse", s.facility), ecg, name, "demo_fixture")
        self.db.refresh(s)

    def clock(self, day: date, hour: int, minute: int = 0) -> datetime:
        """A moment on `day`, never later than the real present."""
        return min(datetime.combine(day, time(hour, minute)), REAL_NOW - timedelta(minutes=1))

    def case(self, phc_index: int, kind: str, days_ago: int, **extra):
        """Drive one patient as far as `kind` says."""
        db, r, phc = self.db, self.rng, self.phcs[phc_index]
        nurse, doctor = self.who("nurse", phc), self.who("medical_officer", phc)
        day = REAL_NOW.date() - timedelta(days=days_ago)
        if day.weekday() == 6:
            day -= timedelta(days=1)
        hour, minute = r.randint(9, 12), r.randint(0, 50)
        flagged = kind.startswith("flag")
        high_risk = kind == "ineligible_none" or (not flagged and r.random() < 0.2)
        symptoms = [] if high_risk else r.sample(["breathless_activity", "fatigue", "leg_swelling"], r.choice([1, 1, 2]))
        conditions = r.sample(["diabetes", "hypertension", "kidney_disease", "tobacco"], r.choice([1, 2]))
        if high_risk and "diabetes" not in conditions:
            conditions.append("diabetes")
        if flagged and r.random() < 0.3:
            conditions.append("previous_cardiac")
        if kind == "ineligible_none":
            conditions, symptoms = [], []

        with at(self.clock(day, hour, minute)):
            s = self.register(phc, **{"conditions": conditions, "symptoms": symptoms, **extra})
            if kind == "draft":
                return s
            if kind.startswith("emergency"):
                intake.red_flags(db, s, [r.choice(["severe_breathlessness", "acute_chest_pain", "collapse"])], "Seen in the outpatient queue", nurse)
                db.refresh(s)
                if kind == "emergency_managed":
                    review.resolve_emergency(db, s, doctor, "managed", "Assessed urgently and transferred to the district hospital.")
                return s
            intake.red_flags(db, s, [], None, nurse)
            intake.run_eligibility(db, s, nurse)
            if s.status == "ineligible" or kind == "awaiting_ecg":
                return s
            key = {"poor": "poor_quality", "repeat": "poor_quality", "unknown": "unknown_valid"}.get(kind.split("_")[0])
            self.attach(s, key or r.choice(["flagged_a", "flagged_b"] if flagged else ["not_flagged_a", "not_flagged_b"]))
            if kind == "ecg_only":
                return s
            intake.submit(db, s, nurse, doctor.id)
            s.audit_selected = kind.startswith("audit")
        if kind in ("flag_pending", "clear_pending", "poor_pending", "unknown_pending"):
            return s

        def decide(decision, **kw):
            args = {"notes": None, "override_reason": None, "priority": None, "priority_reason": None, **kw}
            review.review(db, s, doctor, decision=decision, **args)
            db.refresh(s)

        with at(self.clock(day, hour + 1, minute)):
            if kind == "repeat_requested":
                decide("repeat_ecg", notes="Several leads have no signal. Please repeat.")
                return s
            if kind in ("clear", "clear_closed", "poor"):
                decide("normal_pathway", notes="Blood pressure and sugar follow-up at the NCD clinic.")
                if kind == "clear_closed":
                    results.close(db, s, doctor, "No referral required")
                return s
            if kind == "flag_overridden":
                decide("normal_pathway", override_reason="Recent Echo at another hospital was normal. Report seen.")
                return s
            if kind == "withdrawn":
                review.withdraw(db, s, nurse, "Patient does not want further tests")
                return s
            suggestion = review.suggested_priority(s)["priority"]
            reason = "Symptoms are getting worse and examination findings need an Echo." if kind.startswith("override") else None
            decide("approve_referral", priority=suggestion, override_reason=reason, notes="Echo to assess heart pumping function.")
        ref = s.referral
        stage = kind.split("_", 1)[1]
        if stage == "unbooked":
            return s

        real_today = REAL_NOW.date()
        with at(self.clock(day, hour + 1, min(59, minute + 5))):
            slots = [x for f in scheduling.available_slots(db, ref)["facilities"][:1] for x in f["slots"]]
            if stage == "booked":
                options = [x for x in slots if x["starts_at"].date() >= real_today and x["starts_at"] > REAL_NOW]
                pick = options[r.randint(0, min(14, len(options) - 1))]
            elif stage == "today":
                options = [x for x in slots if x["starts_at"].date() == real_today] or [x for x in slots if x["starts_at"] > REAL_NOW]
                pick = options[0]
            else:
                options = [x for x in slots if x["starts_at"].date() < real_today]
                pick = options[r.randint(len(options) // 3, len(options) - 1)]
            appointment = scheduling.book(db, ref, pick["id"], nurse)
        db.refresh(ref)
        db.refresh(s)
        if stage in ("booked", "today"):
            return s
        physician = self.who("echo_doctor", appointment.slot.echo_facility.facility)
        visit = appointment.slot.starts_at
        asha = self.who("asha", phc)
        if stage == "missed":
            with at(min(visit + timedelta(hours=2), REAL_NOW)):
                scheduling.mark_missed(db, appointment, physician)
            return s
        with at(min(visit + timedelta(hours=1), REAL_NOW)):
            low = kind.startswith("flag") and "low" in kind
            ef = r.choice([28, 32, 34, 36, 38]) if low else r.choice([55, 58, 60, 62])
            results.save_draft(db, ref, EchoResultIn(
                exam_date=visit.date(), ef_percent=ef, interpretation="low_ef" if low else "normal_ef",
                findings="Reduced left ventricular pumping. Chambers mildly enlarged." if low else "Left ventricular function within the normal range.",
                recommendations="Medical Officer review and treatment planning." if low else "Continue risk-factor control."), physician)
            db.refresh(ref)
            results.finalise(db, ref, physician)
            db.refresh(s)
        if stage.endswith("returned"):
            return s
        with at(min(visit + timedelta(hours=20), REAL_NOW)):
            results.record_treatment(db, s, TreatmentIn(
                treatment_started=low, plan="Treatment started by the Medical Officer. Review at the PHC." if low else "No new treatment. Continue NCD clinic review.",
                next_review_date=today() + timedelta(days=7)), doctor)
        if stage.endswith("follow"):
            return s
        with at(min(visit + timedelta(hours=44), REAL_NOW)):
            task = db.scalar(select(m.FollowUpTask).where(m.FollowUpTask.screening_id == s.id, m.FollowUpTask.kind == "after_result"))
            follow_up.record_action(db, task, asha, "contacted", None)
            follow_up.record_action(db, task, asha, "completed", "Patient visited the PHC.")
            db.refresh(s)
            results.close(db, s, doctor, "Follow-up complete")
        return s

    def lakshmi(self):
        """Featured journey. Left at 'Awaiting ECG' so each of the five roles has a live step to perform."""
        db, phc = self.db, self.phcs[0]
        with at(REAL_NOW - timedelta(minutes=5)):
            s = self.register(phc, conditions=["diabetes"], symptoms=["breathless_activity"], age=58, gender="female", name="Lakshmi",
                              notes="Breathlessness while climbing stairs")
            intake.red_flags(db, s, [], None, self.who("nurse", phc))
            intake.run_eligibility(db, s, self.who("nurse", phc))
        assert s.code == "HP-0412", s.code


# (scenario, how many at the featured PHC, how many elsewhere, days ago range)
PLAN = [
    ("flag_low_closed", 1, 2, (17, 24)), ("flag_low_follow", 1, 1, (12, 16)), ("flag_low_returned", 1, 1, (9, 12)),
    ("flag_ok_closed", 1, 2, (17, 24)), ("flag_ok_returned", 0, 1, (9, 12)), ("flag_missed", 1, 2, (8, 12)),
    ("flag_booked", 1, 1, (1, 3)), ("flag_today", 1, 0, (3, 5)), ("flag_unbooked", 1, 1, (0, 1)), ("flag_overridden", 0, 1, (5, 9)),
    ("flag_pending", 1, 1, (0, 1)), ("override_booked", 1, 0, (2, 4)), ("override_ok_closed", 0, 1, (17, 22)), ("audit_ok_closed", 0, 1, (17, 22)),
    ("audit_booked", 1, 0, (2, 4)),
    ("clear_pending", 2, 3, (0, 1)), ("poor_pending", 1, 1, (0, 1)), ("unknown_pending", 0, 1, (0, 1)), ("clear", 4, 17, (2, 26)),
    ("clear_closed", 4, 22, (3, 28)), ("poor", 0, 3, (6, 20)), ("repeat_requested", 1, 1, (0, 1)), ("ineligible_none", 1, 3, (1, 20)),
    ("emergency_open", 1, 0, (0, 0)), ("emergency_managed", 1, 1, (4, 15)), ("draft", 1, 1, (0, 0)), ("awaiting_ecg", 1, 1, (0, 0)),
    ("ecg_only", 1, 0, (0, 0)), ("withdrawn", 0, 1, (5, 15)),
]
REAL_NOW: datetime = now()


def populate() -> None:
    global REAL_NOW
    REAL_NOW = now()
    # Monitoring is evaluated once at the end instead of after every seeded step.
    originals = intake.evaluate, results.evaluate
    intake.evaluate = results.evaluate = lambda db: None
    try:
        with SessionLocal() as db:
            seeder = Seeder(db)
            seeder.build_network()
            with at(REAL_NOW - timedelta(days=32)):
                for echo in seeder.echos.values():
                    ensure_slots(db, echo, today())
            db.commit()
            jobs, others = [], 0
            for kind, here, elsewhere, (lo, hi) in PLAN:
                jobs += [(0, kind, seeder.rng.randint(lo, hi)) for _ in range(here)]
                for _ in range(elsewhere):
                    # The three past poor-quality ECGs go to one PHC, which triggers a monitoring alert there.
                    index = 3 if kind == "poor" else 1 + others % 9
                    others += kind != "poor"
                    jobs.append((index, kind, seeder.rng.randint(lo, hi)))
            jobs.sort(key=lambda j: -j[2])
            for index, kind, days in jobs:
                seeder.case(index, kind, days)
                db.commit()
            seeder.lakshmi()
            assert seeder.count == 100, seeder.count
            # Older notifications have been read; today's are new.
            midnight = datetime.combine(REAL_NOW.date(), time.min)
            for note in db.scalars(select(m.Notification).where(m.Notification.created_at < midnight)):
                note.read_at = note.created_at + timedelta(hours=3)
            db.flush()
            for echo in seeder.echos.values():
                ensure_slots(db, echo)
                review_capacity(db, echo)
            evaluate(db)
            db.commit()
    finally:
        intake.evaluate, results.evaluate = originals


def reset_database() -> None:
    if not get_settings().demo_enabled:
        raise RuntimeError("Demo data cannot be loaded in production")
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    for report in (get_settings().storage_dir / "reports").glob("*"):
        report.unlink()
    populate()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--reset", action="store_true", help="delete all data and rebuild the demo")
    args = parser.parse_args()
    if not get_settings().demo_enabled:
        sys.exit("Demo data cannot be loaded in production. Use: python -m seed.create_admin")
    migrate()
    with SessionLocal() as db:
        empty = db.scalar(select(m.User.id).limit(1)) is None
    if args.reset:
        reset_database()
    elif empty:
        populate()
    else:
        with SessionLocal() as db:
            added = add_extra_doctors(db) if db.scalar(select(m.User.id).where(m.User.staff_id == "DEMO-1")) else 0
            db.commit()
        print(f"Existing data kept. Demo doctors added: {added}. Use --reset to rebuild everything.")
        return
    print("Demo data ready.")


if __name__ == "__main__":
    main()

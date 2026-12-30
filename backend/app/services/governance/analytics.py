"""Programme analytics. Returns counts only: no patient-level rows leave this module."""
from collections import Counter, defaultdict
from datetime import date, datetime, time, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.core.clock import today
from app.models import (
    Appointment, AppointmentSlot, EchoFacility, EcgRecording, Facility, FacilityEchoLink, FollowUpTask, Patient, Referral, Screening,
)
from app.services.governance.monitoring import age_group


class Filters:
    def __init__(self, date_from: date | None = None, date_to: date | None = None, district_id: str | None = None,
                 phc_id: str | None = None, chc_id: str | None = None, echo_facility_id: str | None = None,
                 age_group: str | None = None, gender: str | None = None):
        self.date_from, self.date_to, self.district_id, self.phc_id = date_from, date_to, district_id, phc_id
        self.echo_id = echo_facility_id
        self.chc_id, self.age_group, self.gender = chc_id, age_group, gender


def _screenings(db: Session, f: Filters) -> list[Screening]:
    q = select(Screening).join(Screening.patient).join(Screening.facility).options(
        selectinload(Screening.ecgs).selectinload(EcgRecording.inference),
        selectinload(Screening.referral).selectinload(Referral.result),
        selectinload(Screening.referral).selectinload(Referral.appointments),
        selectinload(Screening.treatment), selectinload(Screening.emergencies), selectinload(Screening.patient), selectinload(Screening.facility),
    )
    if f.date_from:
        q = q.where(Screening.created_at >= datetime.combine(f.date_from, time.min))
    if f.date_to:
        q = q.where(Screening.created_at <= datetime.combine(f.date_to, time.max))
    if f.district_id:
        q = q.where(Facility.district_id == f.district_id)
    if f.phc_id:
        q = q.where(Screening.facility_id == f.phc_id)
    if f.chc_id:  # screenings from PHCs linked to this CHC / hospital
        q = q.where(Screening.facility_id.in_(
            select(FacilityEchoLink.phc_id).join(EchoFacility).where(EchoFacility.facility_id == f.chc_id)))
    if f.echo_id:
        q = q.where(Screening.id.in_(select(Referral.screening_id).where(Referral.echo_facility_id == f.echo_id)))
    if f.gender:
        q = q.where(Patient.gender == f.gender)
    rows = list(db.scalars(q))
    return [s for s in rows if not f.age_group or age_group(s.age_at_screening) == f.age_group]


def _outcome(s: Screening) -> str | None:
    return next((e.inference.outcome for e in reversed(s.ecgs) if e.inference and e.inference.outcome), None)


def _final(s: Screening):
    return s.referral.result if s.referral and s.referral.result and s.referral.result.status == "final" else None


def _counts(rows: list[Screening]) -> dict:
    with_ecg = [s for s in rows if s.ecgs]
    return {
        "screened": len(with_ecg),
        "registered": len(rows),
        "flagged": sum(_outcome(s) == "flagged" for s in rows),
        "referrals": sum(s.referral is not None for s in rows),
        "echo_completed": sum(_final(s) is not None for s in rows),
        "confirmed_low_ef": sum(bool(_final(s)) and _final(s).interpretation == "low_ef" for s in rows),
        "treatment_started": sum(any(t.treatment_started for t in s.treatment) for s in rows),
        "missed": sum(a.status == "missed" for s in rows if s.referral for a in s.referral.appointments),
        "emergencies": sum(bool(s.emergencies) for s in rows),
    }


def overview(db: Session, f: Filters) -> dict:
    rows = _screenings(db, f)
    facilities = list(db.scalars(select(Facility).where(Facility.type == "PHC")))
    if f.district_id:
        facilities = [p for p in facilities if p.district_id == f.district_id]
    if f.phc_id:
        facilities = [p for p in facilities if p.id == f.phc_id]
    trend: dict[date, Counter] = {}
    end = min(f.date_to or today(), today())
    start = max(f.date_from, end - timedelta(days=89)) if f.date_from else end - timedelta(days=29)
    for i in range((end - start).days + 1):
        trend[start + timedelta(days=i)] = Counter()
    for s in rows:
        if s.ecgs and (c := trend.get(s.created_at.date())) is not None:
            c["screened"] += 1
            c["flagged"] += _outcome(s) == "flagged"
    districts = defaultdict(list)
    for s in rows:
        districts[s.facility.district.name].append(s)
    return {
        "totals": {
            **_counts(rows), "phcs": len(facilities),
            "active_phcs": sum(p.is_active and p.ecg_working for p in facilities),
            "ai_paused": sum(not p.ai_enabled for p in facilities),
            "echo_utilisation": _utilisation(db, f),
            "booked": sum(bool(s.referral and s.referral.appointments) for s in rows), **_follow_ups(db, rows),
        },
        "trend": [{"date": d, "screened": c["screened"], "flagged": c["flagged"]} for d, c in trend.items()],
        "districts": [{"district": name, **_counts(items)} for name, items in sorted(districts.items())],
    }


def _follow_ups(db: Session, rows: list[Screening]) -> dict:
    """ASHA tasks for these screenings. Cancelled tasks were never due, so they are left out."""
    ids = {s.id for s in rows}
    tasks = [status for screening_id, status in db.execute(select(FollowUpTask.screening_id, FollowUpTask.status)).all() if screening_id in ids and status != "cancelled"]
    return {"follow_ups": len(tasks), "follow_ups_completed": tasks.count("completed")}


def _utilisation(db: Session, f: Filters) -> float | None:
    start = datetime.combine(today(), time.min)
    end = start + timedelta(days=14)
    conditions = [AppointmentSlot.starts_at.between(start, end), AppointmentSlot.is_blocked.is_(False)]
    if f.echo_id:
        conditions.append(AppointmentSlot.echo_facility_id == f.echo_id)
    if f.district_id:
        conditions.append(AppointmentSlot.echo_facility_id.in_(
            select(EchoFacility.id).join(Facility).where(Facility.district_id == f.district_id)))
    total = db.scalar(select(func.count()).select_from(AppointmentSlot).where(*conditions))
    booked = db.scalar(select(func.count()).select_from(Appointment).join(AppointmentSlot).where(
        *conditions, Appointment.status.in_(["booked", "completed", "missed"])))
    return booked / total if total else None


def screening_analytics(db: Session, f: Filters) -> dict:
    rows = _screenings(db, f)

    def split(key) -> list[dict]:
        groups = defaultdict(list)
        for s in rows:
            groups[key(s)].append(s)
        return [{"name": k, **_counts(v)} for k, v in sorted(groups.items())]

    outcomes = Counter()
    for s in rows:
        if s.ecgs:
            outcomes[_outcome(s) or "no_result"] += 1
    return {
        "totals": _counts(rows),
        "outcomes": {k: outcomes.get(k, 0) for k in ("flagged", "not_flagged", "cannot_read", "no_result")},
        "status": dict(Counter(s.status for s in rows)),
        "category": dict(Counter(s.category or "not_assessed" for s in rows)),
        "by_phc": split(lambda s: s.facility.name),
        "by_age": split(lambda s: age_group(s.age_at_screening)),
        "by_gender": split(lambda s: s.patient.gender.capitalize()),
    }


def referral_performance(db: Session, f: Filters) -> dict:
    refs = [s.referral for s in _screenings(db, f) if s.referral]
    by_priority = []
    for p in ("P1", "P2", "P3"):
        group = [r for r in refs if r.priority == p]
        done = [r for r in group if r.result and r.result.status == "final"]
        waits = [(r.result.exam_date - r.approved_at.date()).days for r in done]
        by_priority.append({
            "priority": p, "referrals": len(group), "completed": len(done),
            "within_target": sum(r.result.exam_date <= r.target_date for r in done),
            "average_wait_days": round(sum(waits) / len(waits), 1) if waits else None,
            "waiting_booking": sum(r.status == "awaiting_booking" for r in group),
            "missed": sum(r.status == "missed" for r in group),
            "overdue": sum(r.target_date < today() and r.status in ("awaiting_booking", "booked", "missed") for r in group),
        })
    by_echo = defaultdict(Counter)
    for r in refs:
        c = by_echo[r.echo_facility.facility.name]
        c["referrals"] += 1
        c[r.status] += 1
    return {
        "by_priority": by_priority,
        "status": dict(Counter(r.status for r in refs)),
        "by_echo_facility": [{"name": n, **{k: c.get(k, 0) for k in ("referrals", "awaiting_booking", "booked", "completed", "missed", "cancelled")}}
                             for n, c in sorted(by_echo.items())],
    }

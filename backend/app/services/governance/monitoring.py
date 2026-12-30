"""Proposed AI programme indicators, computed from what is actually in the database.

These are monitoring rules from the case proposal, not validated clinical
standards. No sensitivity or specificity is calculated: most patients never get
an Echo, so there is no reference standard to calculate it from.
"""
import hashlib
from dataclasses import dataclass, field

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.core.clock import now, today
from app.core.rules import clinical_rules
from app.models import AiMonitoringRecord, EcgRecording, Facility, Referral, Screening
from app.services.notifications.service import notify, staff
from app.security.roles import ADMIN

METRICS = {
    "flag_rate": "Screening flag rate",
    "confirmed_share": "Echo-confirmed share of flagged patients",
    "quality_rejection": "ECG quality rejection rate",
    "echo_completion": "Echo completion rate",
    "audited_negative_low_ef": "Low EF among audited negative screenings",
}


@dataclass
class Tally:
    ok: int = 0
    total: int = 0

    def add(self, hit: bool):
        self.total += 1
        self.ok += bool(hit)

    @property
    def rate(self) -> float | None:
        return self.ok / self.total if self.total else None


@dataclass
class Indicators:
    tallies: dict[str, Tally] = field(default_factory=lambda: {k: Tally() for k in METRICS})

    def add(self, s: Screening) -> None:
        t = self.tallies
        for ecg in s.ecgs:
            if ecg.inference and ecg.inference.status in ("completed", "unavailable"):
                t["quality_rejection"].add(ecg.inference.outcome == "cannot_read")
        final = next((e.inference.outcome for e in reversed(s.ecgs) if e.inference and e.inference.outcome), None)
        if final in ("flagged", "not_flagged"):
            t["flag_rate"].add(final == "flagged")
        r = s.referral
        if not r:
            return
        result = r.result if r.result and r.result.status == "final" else None
        if result or r.status == "missed" or (r.target_date < today() and r.status != "cancelled"):
            t["echo_completion"].add(bool(result))
        if result and final == "flagged":
            t["confirmed_share"].add(result.interpretation == "low_ef")
        if result and final == "not_flagged" and r.is_audit:
            t["audited_negative_low_ef"].add(result.interpretation == "low_ef")

    def report(self) -> list[dict]:
        rules = clinical_rules()["monitoring"]
        lo, hi = rules["flag_rate_min"], rules["flag_rate_max"]
        tests = {
            "flag_rate": (f"{lo:.0%} to {hi:.0%}", lambda v: v < lo or v > hi),
            "confirmed_share": (f"at least {rules['confirmed_share_min']:.0%}", lambda v: v < rules["confirmed_share_min"]),
            "quality_rejection": (f"at most {rules['quality_rejection_max']:.0%}", lambda v: v > rules["quality_rejection_max"]),
            "echo_completion": (f"at least {rules['echo_completion_min']:.0%}", lambda v: v < rules["echo_completion_min"]),
            "audited_negative_low_ef": (f"at most {rules['audited_negative_low_ef_max']:.0%}",
                                        lambda v: v > rules["audited_negative_low_ef_max"]),
        }
        out = []
        for key, tally in self.tallies.items():
            threshold, breached = tests[key]
            enough = tally.total >= rules["minimum_sample"]
            if not enough:
                status = "too_few"
            else:
                status = "breach" if breached(tally.rate) else "ok"
            out.append({"metric": key, "label": METRICS[key], "value": tally.rate, "numerator": tally.ok,
                        "denominator": tally.total, "threshold": threshold, "status": status})
        return out


def selected_for_audit(screening_id: str) -> bool:
    """Deterministic pseudo-random pick of the configured share of negative screenings."""
    fraction = clinical_rules()["monitoring"]["audit_fraction"]
    return int(hashlib.sha256(f"audit:{screening_id}".encode()).hexdigest()[:8], 16) / 0xFFFFFFFF < fraction


def _load(db: Session) -> list[Screening]:
    return list(db.scalars(select(Screening).options(
        selectinload(Screening.ecgs).selectinload(EcgRecording.inference),
        selectinload(Screening.referral).selectinload(Referral.result),
        selectinload(Screening.patient), selectinload(Screening.facility),
    )))


def _group(rows: list[Screening], key) -> list[dict]:
    groups: dict[str, Indicators] = {}
    for s in rows:
        if (name := key(s)) is not None:
            groups.setdefault(name, Indicators()).add(s)
    return [{"name": n, "indicators": i.report()} for n, i in sorted(groups.items())]


def age_group(age: int) -> str:
    return "18-39" if age < 40 else "40-59" if age < 60 else "60 and over"


def dashboard(db: Session) -> dict:
    rows, overall = _load(db), Indicators()
    for s in rows:
        overall.add(s)
    return {
        "overall": overall.report(),
        "by_age": _group(rows, lambda s: age_group(s.age_at_screening)),
        "by_sex": _group(rows, lambda s: s.patient.gender.capitalize()),
        "by_facility": _group(rows, lambda s: s.facility.name),
        "by_device": _group(rows, lambda s: s.facility.ecg_device if s.ecgs else None),
    }


def evaluate(db: Session) -> None:
    """Open an alert for each new breach and clear alerts that no longer apply."""
    rows = _load(db)
    scopes: dict[str | None, Indicators] = {None: Indicators()}
    names = {None: "Programme"}
    for s in rows:
        scopes[None].add(s)
        scopes.setdefault(s.facility_id, Indicators()).add(s)
        names[s.facility_id] = s.facility.name
    open_records = {(r.facility_id, r.metric): r for r in db.scalars(select(AiMonitoringRecord).where(AiMonitoringRecord.status == "open")).all()}
    for facility_id, indicators in scopes.items():
        for item in indicators.report():
            record = open_records.get((facility_id, item["metric"]))
            if item["status"] == "breach" and record:
                record.value, record.sample_size = item["value"], item["denominator"]
            elif item["status"] == "breach":
                db.add(AiMonitoringRecord(facility_id=facility_id, metric=item["metric"], value=item["value"],
                                          threshold=item["threshold"], sample_size=item["denominator"]))
                notify(db, staff(db, ADMIN), "ai_monitoring", f"AI monitoring alert: {names[facility_id]}",
                       f"{item['label']} is {item['value']:.0%} (proposed range: {item['threshold']}).", "/admin/ai-monitoring", "warning")
            elif record:
                record.status, record.cleared_at = "cleared", now()
    db.flush()


def alerts(db: Session) -> list[dict]:
    names = dict(db.execute(select(Facility.id, Facility.name)).all())
    return [
        {"id": r.id, "scope": names.get(r.facility_id, "Programme"), "metric": METRICS[r.metric], "value": r.value,
         "threshold": r.threshold, "sample_size": r.sample_size, "status": r.status, "created_at": r.created_at}
        for r in db.scalars(select(AiMonitoringRecord).order_by(AiMonitoringRecord.status.desc(), AiMonitoringRecord.created_at.desc()).limit(100)).all()
    ]

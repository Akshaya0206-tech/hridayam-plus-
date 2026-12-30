"""Capacity-aware screening allowance.

Only one thing is ever limited here: *additional* screening of high-risk people
who have no symptoms. The engine never blocks symptomatic patients, never rejects
a referral and never touches the AI threshold.
"""
import math
from datetime import datetime, time, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.clock import now, today
from app.models import (
    Appointment, AppointmentSlot, CapacityPolicy, CapacitySnapshot, EchoFacility, Facility, FacilityEchoLink, Referral,
    Screening,
)
from app.services.capacity.slots import ensure_slots
from app.services.notifications.service import notify_admins_once_today


def allowance(*, total_slots: int, booked: int, backlog: int, phcs: int, working_days: int,
              symptomatic_per_phc: int, flag_rate: float, audit_reserve: float, maximum: int) -> dict:
    """Pure calculation, kept free of database access so it can be tested and explained."""
    reserved = math.ceil(total_slots * audit_reserve)
    symptomatic = phcs * symptomatic_per_phc * flag_rate * working_days
    spare = total_slots - booked - backlog - reserved - symptomatic
    committed = booked + backlog + reserved + symptomatic
    per_phc = 0
    if phcs and working_days and flag_rate > 0:
        per_phc = math.floor(spare / working_days / (phcs * flag_rate) + 1e-9)
    elif phcs and working_days:
        per_phc = maximum
    return {
        "audit_reserved": reserved,
        "expected_symptomatic_demand": round(symptomatic, 1),
        "spare_slots": round(spare, 1),
        "shortage": max(0, math.ceil(-spare)),
        "allowance_per_phc": max(0, min(maximum, per_phc)),
        "committed_utilisation": round(committed / total_slots, 3) if total_slots else 1.0,
        "booked_utilisation": round(booked / total_slots, 3) if total_slots else 0.0,
    }


def policy_for(db: Session, echo_id: str | None) -> CapacityPolicy:
    override = db.scalar(select(CapacityPolicy).where(CapacityPolicy.echo_facility_id == echo_id)) if echo_id else None
    default = override or db.scalar(select(CapacityPolicy).where(CapacityPolicy.echo_facility_id.is_(None)))
    if not default:
        default = CapacityPolicy(
            max_additional_per_phc=3, symptomatic_per_phc=5, expected_flag_rate=0.193, audit_reserve=0.08,
            horizon_days=14, warning_utilisation=0.85,
        )
        db.add(default)
        db.flush()
    return default


def echo_status(db: Session, echo: EchoFacility) -> dict:
    ensure_slots(db, echo)
    policy = policy_for(db, echo.id)
    start, end = now(), datetime.combine(today() + timedelta(days=policy.horizon_days), time.max)
    in_window = (AppointmentSlot.echo_facility_id == echo.id, AppointmentSlot.starts_at.between(start, end))
    booked = db.scalar(
        select(func.count()).select_from(Appointment).join(AppointmentSlot)
        .where(*in_window, Appointment.status == "booked")
    )
    open_times = list(db.scalars(select(AppointmentSlot.starts_at).where(*in_window, AppointmentSlot.is_blocked.is_(False))))
    if echo.equipment_status != "working":
        open_times = []
    backlog = db.scalar(
        select(func.count()).select_from(Referral)
        .where(Referral.echo_facility_id == echo.id, Referral.status.in_(["awaiting_booking", "missed"]))
    )
    phcs = db.scalar(
        select(func.count()).select_from(FacilityEchoLink).join(Facility, Facility.id == FacilityEchoLink.phc_id)
        .where(FacilityEchoLink.echo_facility_id == echo.id, FacilityEchoLink.rank == 1, Facility.is_active.is_(True))
    )
    days = len({t.date() for t in open_times})
    result = allowance(
        total_slots=len(open_times), booked=booked, backlog=backlog, phcs=phcs, working_days=days,
        symptomatic_per_phc=policy.symptomatic_per_phc, flag_rate=policy.expected_flag_rate,
        audit_reserve=policy.audit_reserve, maximum=policy.max_additional_per_phc,
    )
    warnings = []
    if echo.equipment_status != "working":
        warnings.append("Echo equipment is under maintenance")
    if result["shortage"]:
        warnings.append(f"Expected demand exceeds capacity by {result['shortage']} appointments")
    elif result["committed_utilisation"] >= policy.warning_utilisation:
        warnings.append(f"Expected use is {result['committed_utilisation']:.0%} of capacity")
    return {
        "echo_facility_id": echo.id, "facility_id": echo.facility_id, "name": echo.facility.name,
        "district_id": echo.facility.district_id, "district": echo.facility.district.name,
        "horizon_days": policy.horizon_days, "working_days": days, "linked_phcs": phcs,
        "total_slots": len(open_times), "booked_slots": booked, "remaining_slots": max(0, len(open_times) - booked),
        "backlog": backlog, "daily_slots": echo.daily_slots, "equipment_status": echo.equipment_status,
        "max_additional_per_phc": policy.max_additional_per_phc, "warnings": warnings, **result,
    }


def primary_echo(facility: Facility) -> EchoFacility | None:
    return facility.echo_links[0].echo_facility if facility.echo_links else None


def phc_allowance(db: Session, facility: Facility) -> dict:
    echo = primary_echo(facility)
    status = echo_status(db, echo) if echo else None
    allowed = status["allowance_per_phc"] if status else 0
    midnight = datetime.combine(today(), time.min)
    used = db.scalar(
        select(func.count()).select_from(Screening).where(
            Screening.facility_id == facility.id, Screening.category == "high_risk", Screening.eligibility_at >= midnight,
        )
    )
    return {
        "allowance": allowed, "used": used, "remaining": max(0, allowed - used),
        "echo_facility": status["name"] if status else None,
        "echo_remaining_slots": status["remaining_slots"] if status else 0,
        "note": "Applies only to high-risk patients without symptoms. Symptomatic patients are never limited.",
    }


def district_status(statuses: list[dict]) -> list[dict]:
    groups: dict[str, dict] = {}
    for s in statuses:
        g = groups.setdefault(s["district_id"], {
            "district_id": s["district_id"], "district": s["district"], "total_slots": 0, "booked_slots": 0, "backlog": 0,
            "linked_phcs": 0, "shortage": 0, "remaining_slots": 0, "_committed": 0.0,
        })
        for key in ("total_slots", "booked_slots", "backlog", "linked_phcs", "shortage", "remaining_slots"):
            g[key] += s[key]
        g["_committed"] += s["committed_utilisation"] * s["total_slots"]
    for g in groups.values():
        g["committed_utilisation"] = round(g.pop("_committed") / g["total_slots"], 3) if g["total_slots"] else 1.0
    return sorted(groups.values(), key=lambda g: g["district"])


def review_capacity(db: Session, echo: EchoFacility) -> dict:
    """Refreshes today's snapshot and warns the programme team when capacity is short."""
    s = echo_status(db, echo)
    snap = db.scalar(
        select(CapacitySnapshot).where(
            CapacitySnapshot.echo_facility_id == echo.id, CapacitySnapshot.snapshot_date == today()
        )
    ) or CapacitySnapshot(echo_facility_id=echo.id, snapshot_date=today())
    snap.total_slots, snap.booked_slots, snap.backlog = s["total_slots"], s["booked_slots"], s["backlog"]
    snap.allowance_per_phc, snap.utilisation = s["allowance_per_phc"], s["committed_utilisation"]
    db.add(snap)
    db.flush()
    if s["warnings"]:
        notify_admins_once_today(
            db, "capacity_warning", f"Capacity warning: {s['name']}", ". ".join(s["warnings"]) + ".", "/admin/capacity"
        )
    return s

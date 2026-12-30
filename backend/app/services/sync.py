"""Applies actions recorded offline. Each item succeeds or fails on its own."""
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import AppError, Forbidden
from app.models import SyncRecord, User
from app.schemas.inputs import AssessmentIn, FollowUpIn, ScreeningIn, SyncItemIn
from app.security.access import get_referral, get_task
from app.security.roles import ASHA, DOCTOR, NURSE
from app.services import follow_up
from app.services.referrals import scheduling
from app.services.screening import intake

ALLOWED = {"screening_draft": {NURSE}, "follow_up_action": {ASHA}, "booking_request": {NURSE, DOCTOR}}


def _apply(db: Session, item: SyncItemIn, user: User) -> dict:
    p = item.payload
    if user.role_code not in ALLOWED[item.kind]:
        raise Forbidden("Your role cannot synchronise this kind of record.")
    if item.kind == "screening_draft":
        screening = intake.create(db, ScreeningIn(**{**p.get("screening", {}), "client_ref": item.client_ref}), user)
        if p.get("assessment"):
            intake.save_assessment(db, screening, AssessmentIn(**p["assessment"]), user)
        return {"screening_id": screening.id, "code": screening.code}
    if item.kind == "follow_up_action":
        body = FollowUpIn(**p.get("body", {}))
        task = follow_up.record_action(db, get_task(db, user, str(p.get("task_id"))), user, body.action, body.note, body.base_version, True)
        return {"task_id": task.id, "version": task.version}
    referral = get_referral(db, user, str(p.get("referral_id")))
    appointment = scheduling.book(db, referral, str(p.get("slot_id")), user)
    return {"appointment_id": appointment.id, "starts_at": appointment.slot.starts_at.isoformat()}


def sync(db: Session, items: list[SyncItemIn], user: User) -> list[dict]:
    out = []
    for item in items:
        previous = db.scalar(select(SyncRecord).where(SyncRecord.client_ref == item.client_ref))
        if previous:
            if previous.user_id != user.id:
                out.append({"client_ref": item.client_ref, "status": "rejected", "message": "Unknown record.", "result": None})
            else:
                out.append({"client_ref": item.client_ref, "message": previous.message, "result": previous.result,
                            "status": "duplicate" if previous.status == "applied" else previous.status})
            continue
        status, message, result = "applied", None, None
        try:
            with db.begin_nested():
                result = _apply(db, item, user)
        except ValidationError as exc:
            status, message = "rejected", exc.errors()[0]["msg"]
        except AppError as exc:
            status, message = "conflict" if exc.status == 409 else "rejected", exc.message
        except IntegrityError:
            status, message = "conflict", "This record conflicts with newer data."
        db.expire_all()
        db.add(SyncRecord(client_ref=item.client_ref, user_id=user.id, kind=item.kind, status=status, message=message,
                          result=result, recorded_at=item.recorded_at.replace(tzinfo=None) if item.recorded_at else None))
        db.commit()
        out.append({"client_ref": item.client_ref, "status": status, "message": message, "result": result})
    return out

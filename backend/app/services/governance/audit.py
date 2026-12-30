from sqlalchemy.orm import Session

from app.models import AuditLog, User


def audit(db: Session, user: User | None, action: str, entity: str, entity_id: str | None = None, **detail) -> None:
    """Append one audit entry. Never put names, phone numbers or free-text clinical notes in `detail`."""
    db.add(
        AuditLog(
            user_id=user.id if user else None,
            actor=user.name if user else "System",
            role=user.role_code if user else "system",
            action=action,
            entity=entity,
            entity_id=entity_id,
            detail=detail or None,
        )
    )

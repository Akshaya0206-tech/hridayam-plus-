from datetime import datetime, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import delete, func, or_, select

from app.api.deps import AnyUser, Db
from app.core.clock import now
from app.core.config import get_settings
from app.core.errors import Invalid, NotFound, Unauthorised
from app.models import RevokedToken, User
from app.schemas.inputs import DemoLoginIn, LoginIn, PasswordIn, ProfileIn
from app.schemas.serializers import user_out
from app.security.auth import create_token, current_claims, hash_password, throttle, verify_password
from app.services.governance.audit import audit

router = APIRouter(prefix="/auth", tags=["Authentication"])
# Compared against when the account is unknown, so response time does not reveal which emails exist.
_DUMMY_HASH = hash_password("unused-password")


def _session(db, user: User, method: str) -> dict:
    token, expires = create_token(user)
    user.last_login_at = now()
    audit(db, user, "auth.login", "user", user.id, method=method)
    db.commit()
    return {"access_token": token, "token_type": "bearer", "expires_at": expires, "user": user_out(user)}


@router.post("/login")
def login(body: LoginIn, db: Db):
    key = body.identifier.lower()
    throttle.check(key)
    user = db.scalar(select(User).where(or_(func.lower(User.email) == key, func.lower(User.staff_id) == key)))
    valid = verify_password(body.password, user.password_hash if user else _DUMMY_HASH)
    if not user or not valid or not user.is_active or (user.is_demo and not get_settings().demo_enabled):
        throttle.fail(key)
        audit(db, None, "auth.login_failed", "user", user.id if user else None)
        db.commit()
        raise Unauthorised("Email, staff ID or password is incorrect.", code="invalid_credentials")
    throttle.clear(key)
    return _session(db, user, "password")


@router.get("/demo-accounts")
def demo_accounts(db: Db):
    """Development only: the five featured accounts for quick demonstrations."""
    if not get_settings().demo_enabled:
        raise NotFound("Not found.")
    users = db.scalars(select(User).where(User.is_demo, User.email.like("%@hridayam.demo"), User.staff_id.like("DEMO-%")).order_by(User.staff_id)).all()
    return {"items": [{"email": u.email, "role": u.role_code, "role_name": u.role.name, "name": u.name} for u in users]}


@router.post("/demo-login")
def demo_login(body: DemoLoginIn, db: Db):
    if not get_settings().demo_enabled:
        raise NotFound("Not found.")
    user = db.scalar(select(User).where(User.email == body.email, User.is_demo, User.is_active))
    if not user:
        raise NotFound("Demo account not found.")
    return _session(db, user, "demo")


@router.post("/logout")
def logout(user: AnyUser, db: Db, claims: dict = Depends(current_claims)):
    db.execute(delete(RevokedToken).where(RevokedToken.expires_at < datetime.now(timezone.utc).replace(tzinfo=None)))
    db.add(RevokedToken(jti=claims["jti"], expires_at=datetime.fromtimestamp(claims["exp"], timezone.utc).replace(tzinfo=None)))
    audit(db, user, "auth.logout", "user", user.id)
    db.commit()
    return {"ok": True}


@router.get("/me")
def me(user: AnyUser):
    return user_out(user)


@router.patch("/me")
def update_me(body: ProfileIn, user: AnyUser, db: Db):
    user.language = body.language
    db.commit()
    return user_out(user)


@router.post("/me/password")
def change_password(body: PasswordIn, user: AnyUser, db: Db):
    if user.is_demo:
        raise Invalid("Demo account passwords cannot be changed.")
    if not verify_password(body.current_password, user.password_hash):
        raise Invalid("The current password is incorrect.")
    user.password_hash = hash_password(body.new_password)
    audit(db, user, "auth.password_changed", "user", user.id)
    db.commit()
    return {"ok": True}

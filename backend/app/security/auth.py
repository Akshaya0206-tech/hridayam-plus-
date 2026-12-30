"""Password hashing, JWT sessions and login throttling."""
import time
import uuid
from collections import defaultdict
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt
from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import AppError, Forbidden, Unauthorised
from app.database.session import get_db
from app.models import RevokedToken, User

ALGORITHM = "HS256"
bearer = HTTPBearer(auto_error=False, description="Token returned by /auth/login")


def hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode()[:72], bcrypt.gensalt(get_settings().bcrypt_rounds)).decode()


def verify_password(password: str, hashed: str) -> bool:
    return bcrypt.checkpw(password.encode()[:72], hashed.encode())


def create_token(user: User) -> tuple[str, datetime]:
    issued = datetime.now(timezone.utc)
    expires = issued + timedelta(minutes=get_settings().access_token_minutes)
    payload = {"sub": user.id, "role": user.role_code, "iat": issued, "exp": expires, "jti": str(uuid.uuid4())}
    return jwt.encode(payload, get_settings().secret_key, ALGORITHM), expires


def decode_token(token: str) -> dict:
    try:
        return jwt.decode(token, get_settings().secret_key, [ALGORITHM], options={"require": ["exp", "sub", "jti"]})
    except jwt.ExpiredSignatureError:
        raise Unauthorised("Your session has expired. Please sign in again.", code="session_expired")
    except jwt.PyJWTError:
        raise Unauthorised("Invalid session. Please sign in again.")


def current_claims(credentials: HTTPAuthorizationCredentials | None = Depends(bearer)) -> dict:
    if not credentials:
        raise Unauthorised("Please sign in to continue.")
    return decode_token(credentials.credentials)


def current_user(claims: dict = Depends(current_claims), db: Session = Depends(get_db)) -> User:
    if db.get(RevokedToken, claims["jti"]):
        raise Unauthorised("This session was signed out. Please sign in again.")
    user = db.get(User, claims["sub"])
    if not user or not user.is_active:
        raise Unauthorised("This account is not active.")
    if get_settings().is_production and user.is_demo:
        raise Unauthorised("Demo accounts are disabled.")
    return user


def require(*roles: str):
    """Dependency that admits only the listed roles."""

    def _check(user: User = Depends(current_user)) -> User:
        if user.role_code not in roles:
            raise Forbidden("Your role does not have permission for this action.")
        return user

    return _check


class LoginThrottle:
    """Per-process counter of failed sign-ins. Use a shared store when running several workers."""

    def __init__(self):
        self._failures: dict[str, list[float]] = defaultdict(list)

    def check(self, key: str) -> None:
        s = get_settings()
        cutoff = time.monotonic() - s.login_window_minutes * 60
        self._failures[key] = [t for t in self._failures[key] if t > cutoff]
        if len(self._failures[key]) >= s.login_max_failures:
            raise AppError("Too many failed attempts. Try again later.", code="too_many_attempts", status=429)

    def fail(self, key: str) -> None:
        self._failures[key].append(time.monotonic())

    def clear(self, key: str) -> None:
        self._failures.pop(key, None)


throttle = LoginThrottle()

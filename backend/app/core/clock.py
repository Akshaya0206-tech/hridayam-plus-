"""One clock for the whole backend.

Every timestamp is stored as naive India Standard Time. The programme runs in a
single time zone, so "today" on a dashboard always means the PHC's own day.
"""
from contextlib import contextmanager
from contextvars import ContextVar
from datetime import date, datetime, timedelta, timezone

IST = timezone(timedelta(hours=5, minutes=30))
_override: ContextVar[datetime | None] = ContextVar("clock_override", default=None)


def now() -> datetime:
    return _override.get() or datetime.now(IST).replace(tzinfo=None, microsecond=0)


def today() -> date:
    return now().date()


@contextmanager
def at(moment: datetime):
    """Run code as if it were `moment`. Used only by demo seeding and tests."""
    token = _override.set(moment)
    try:
        yield
    finally:
        _override.reset(token)

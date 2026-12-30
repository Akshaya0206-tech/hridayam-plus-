from collections.abc import Iterator

from sqlalchemy import create_engine, event
from sqlalchemy.engine import Engine
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import get_settings


def build_engine(url: str) -> Engine:
    sqlite = url.startswith("sqlite")
    engine = create_engine(
        url, pool_pre_ping=not sqlite, connect_args={"check_same_thread": False, "timeout": 20} if sqlite else {}
    )
    if sqlite:

        @event.listens_for(engine, "connect")
        def _pragmas(conn, _):
            cur = conn.cursor()
            cur.execute("PRAGMA foreign_keys=ON")
            cur.execute("PRAGMA journal_mode=WAL")
            cur.execute("PRAGMA synchronous=NORMAL")
            cur.close()

    return engine


engine = build_engine(get_settings().database_url)
SessionLocal = sessionmaker(bind=engine, expire_on_commit=False, autoflush=True)


def get_db() -> Iterator[Session]:
    """One session per request. Commits only if the whole request succeeded."""
    db = SessionLocal()
    try:
        yield db
    except DBAPIError:
        # The connection may still hold an old read snapshot. Discard it so the next request starts clean.
        db.invalidate()
        raise
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()

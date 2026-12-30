import re

from sqlalchemy import select
from sqlalchemy.orm import Session


def next_code(db: Session, model, prefix: str) -> str:
    """HP-0413 style running numbers. The unique constraint on `code` guards against races."""
    codes = db.scalars(select(model.code).where(model.code.like(f"{prefix}-%"))).all()
    highest = max((int(m.group(1)) for c in codes if (m := re.fullmatch(rf"{prefix}-(\d+)", c))), default=0)
    return f"{prefix}-{highest + 1:04d}"

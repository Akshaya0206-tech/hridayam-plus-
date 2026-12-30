"""Shared shortcuts for route signatures."""
from typing import Annotated

from fastapi import Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database.session import get_db
from app.models import User
from app.security.auth import current_user, require
from app.security.roles import ADMIN, ASHA, DOCTOR, ECHO, NURSE

Db = Annotated[Session, Depends(get_db)]
AnyUser = Annotated[User, Depends(current_user)]
Nurse = Annotated[User, Depends(require(NURSE))]
Doctor = Annotated[User, Depends(require(DOCTOR))]
Echo = Annotated[User, Depends(require(ECHO))]
Asha = Annotated[User, Depends(require(ASHA))]
Admin = Annotated[User, Depends(require(ADMIN))]
PhcClinical = Annotated[User, Depends(require(NURSE, DOCTOR))]
Clinical = Annotated[User, Depends(require(NURSE, DOCTOR, ECHO))]
PageNo = Annotated[int, Query(ge=1)]
PageSize = Annotated[int, Query(ge=1, le=100)]


def paginate(db: Session, query, page: int, size: int, serialise) -> dict:
    total = db.scalar(select(func.count()).select_from(query.order_by(None).subquery()))
    rows = db.scalars(query.offset((page - 1) * size).limit(size)).unique().all()
    return {"items": [serialise(r) for r in rows], "total": total, "page": page, "page_size": size}

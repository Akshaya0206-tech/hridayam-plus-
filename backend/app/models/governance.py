"""Notifications, capacity, AI oversight, audit, guidelines and offline sync."""
from datetime import date, datetime

from sqlalchemy import DDL, JSON, Boolean, Date, DateTime, Float, ForeignKey, Index, Integer, String, Text, event
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base, Record


class Notification(Record, Base):
    __tablename__ = "notifications"
    __table_args__ = (Index("ix_notifications_user_read", "user_id", "read_at"),)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    kind: Mapped[str] = mapped_column(String(40))
    severity: Mapped[str] = mapped_column(String(10), default="info")  # info | warning | urgent
    title: Mapped[str] = mapped_column(String(160))
    body: Mapped[str] = mapped_column(Text)
    link: Mapped[str | None] = mapped_column(String(200))
    read_at: Mapped[datetime | None] = mapped_column(DateTime)


class CapacityPolicy(Record, Base):
    """facility_id NULL = programme default; otherwise an Echo-facility override."""

    __tablename__ = "capacity_policies"
    echo_facility_id: Mapped[str | None] = mapped_column(ForeignKey("echo_facilities.id"), unique=True)
    max_additional_per_phc: Mapped[int] = mapped_column(Integer, default=3)
    symptomatic_per_phc: Mapped[int] = mapped_column(Integer, default=5)
    expected_flag_rate: Mapped[float] = mapped_column(Float, default=0.193)
    audit_reserve: Mapped[float] = mapped_column(Float, default=0.08)
    horizon_days: Mapped[int] = mapped_column(Integer, default=14)
    warning_utilisation: Mapped[float] = mapped_column(Float, default=0.85)


class CapacitySnapshot(Record, Base):
    __tablename__ = "capacity_snapshots"
    __table_args__ = (Index("uq_capacity_snapshots_day", "echo_facility_id", "snapshot_date", unique=True),)
    echo_facility_id: Mapped[str] = mapped_column(ForeignKey("echo_facilities.id"), index=True)
    snapshot_date: Mapped[date] = mapped_column(Date)
    total_slots: Mapped[int] = mapped_column(Integer)
    booked_slots: Mapped[int] = mapped_column(Integer)
    backlog: Mapped[int] = mapped_column(Integer)
    allowance_per_phc: Mapped[int] = mapped_column(Integer)
    utilisation: Mapped[float] = mapped_column(Float)


class AiMonitoringRecord(Record, Base):
    __tablename__ = "ai_monitoring_records"
    facility_id: Mapped[str | None] = mapped_column(ForeignKey("facilities.id"), index=True)
    metric: Mapped[str] = mapped_column(String(40))
    value: Mapped[float | None] = mapped_column(Float)
    threshold: Mapped[str] = mapped_column(String(40))
    sample_size: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(20), default="open", index=True)  # open | cleared
    cleared_at: Mapped[datetime | None] = mapped_column(DateTime)


class AuditLog(Record, Base):
    """Append-only. Updates and deletes are blocked in the ORM and by triggers."""

    __tablename__ = "audit_logs"
    user_id: Mapped[str | None] = mapped_column(String(36), index=True)
    actor: Mapped[str] = mapped_column(String(120))
    role: Mapped[str] = mapped_column(String(30))
    action: Mapped[str] = mapped_column(String(60), index=True)
    entity: Mapped[str] = mapped_column(String(40))
    entity_id: Mapped[str | None] = mapped_column(String(60), index=True)
    detail: Mapped[dict | None] = mapped_column(JSON)


class GuidelineDocument(Record, Base):
    __tablename__ = "guideline_documents"
    title: Mapped[str] = mapped_column(String(200), unique=True)
    publisher: Mapped[str] = mapped_column(String(160))
    source_url: Mapped[str | None] = mapped_column(String(400))
    kind: Mapped[str] = mapped_column(String(30))  # application_guide | clinical_guideline
    is_verified: Mapped[bool] = mapped_column(Boolean, default=False)
    page_count: Mapped[int] = mapped_column(Integer, default=0)
    added_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"))
    passages: Mapped[list["GuidelinePassage"]] = relationship(
        cascade="all, delete-orphan", order_by="GuidelinePassage.page", back_populates="document"
    )


class GuidelinePassage(Record, Base):
    __tablename__ = "guideline_passages"
    document_id: Mapped[str] = mapped_column(ForeignKey("guideline_documents.id", ondelete="CASCADE"), index=True)
    page: Mapped[int] = mapped_column(Integer)
    heading: Mapped[str | None] = mapped_column(String(200))
    text: Mapped[str] = mapped_column(Text)
    document: Mapped[GuidelineDocument] = relationship(back_populates="passages", lazy="joined")


class SyncRecord(Record, Base):
    """One row per offline action. client_ref is the idempotency key."""

    __tablename__ = "sync_records"
    client_ref: Mapped[str] = mapped_column(String(60), unique=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    kind: Mapped[str] = mapped_column(String(30))
    status: Mapped[str] = mapped_column(String(20))  # applied | conflict | rejected
    message: Mapped[str | None] = mapped_column(Text)
    result: Mapped[dict | None] = mapped_column(JSON)
    recorded_at: Mapped[datetime | None] = mapped_column(DateTime)


# ---- append-only enforcement -------------------------------------------------

AUDIT_TRIGGERS = {
    "sqlite": [
        "CREATE TRIGGER IF NOT EXISTS audit_logs_no_update BEFORE UPDATE ON audit_logs "
        "BEGIN SELECT RAISE(ABORT, 'audit_logs is append-only'); END",
        "CREATE TRIGGER IF NOT EXISTS audit_logs_no_delete BEFORE DELETE ON audit_logs "
        "BEGIN SELECT RAISE(ABORT, 'audit_logs is append-only'); END",
    ],
    "postgresql": [
        "CREATE OR REPLACE FUNCTION audit_logs_block() RETURNS trigger AS $$ "
        "BEGIN RAISE EXCEPTION 'audit_logs is append-only'; END; $$ LANGUAGE plpgsql",
        "CREATE OR REPLACE TRIGGER audit_logs_no_change BEFORE UPDATE OR DELETE ON audit_logs "
        "FOR EACH ROW EXECUTE FUNCTION audit_logs_block()",
    ],
}
for _dialect, _statements in AUDIT_TRIGGERS.items():
    for _sql in _statements:
        event.listen(AuditLog.__table__, "after_create", DDL(_sql.replace("%", "%%")).execute_if(dialect=_dialect))


@event.listens_for(AuditLog, "before_update")
@event.listens_for(AuditLog, "before_delete")
def _audit_is_append_only(*_):
    raise RuntimeError("audit_logs is append-only")

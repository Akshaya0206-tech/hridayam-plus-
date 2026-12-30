"""Patients. Identity lives in its own table, away from clinical and analytics rows."""
from datetime import datetime

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base, Record


class Patient(Record, Base):
    """Pseudonymous clinical subject. Contains no name, phone or address."""

    __tablename__ = "patients"
    __table_args__ = (
        CheckConstraint("age >= 18 AND age <= 120", name="adult_age"),
        CheckConstraint("gender IN ('female','male','other')", name="gender"),
    )
    code: Mapped[str] = mapped_column(String(20), unique=True)
    age: Mapped[int] = mapped_column(Integer)
    gender: Mapped[str] = mapped_column(String(10))
    facility_id: Mapped[str] = mapped_column(ForeignKey("facilities.id"), index=True)
    asha_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), index=True)

    identity: Mapped["PatientIdentity | None"] = relationship(back_populates="patient", cascade="all, delete-orphan")


class PatientIdentity(Record, Base):
    __tablename__ = "patient_identities"
    patient_id: Mapped[str] = mapped_column(ForeignKey("patients.id", ondelete="CASCADE"), unique=True)
    full_name: Mapped[str] = mapped_column(String(120), index=True)
    phone: Mapped[str | None] = mapped_column(String(20))
    village: Mapped[str | None] = mapped_column(String(120))
    preferred_language: Mapped[str] = mapped_column(String(5), default="ta")
    np_ncd_id: Mapped[str | None] = mapped_column(String(40))
    patient: Mapped[Patient] = relationship(back_populates="identity")


class ConsentRecord(Record, Base):
    __tablename__ = "consent_records"
    patient_id: Mapped[str] = mapped_column(ForeignKey("patients.id"), index=True)
    given: Mapped[bool] = mapped_column(Boolean)
    method: Mapped[str] = mapped_column(String(20), default="verbal")  # verbal | written | thumbprint
    form_version: Mapped[str] = mapped_column(String(20), default="demo-1.0")
    recorded_by: Mapped[str] = mapped_column(ForeignKey("users.id"))
    recorded_at: Mapped[datetime] = mapped_column(DateTime)
    withdrawn_at: Mapped[datetime | None] = mapped_column(DateTime)

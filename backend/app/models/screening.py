"""Screening episode and everything attached to it before a referral exists."""
from datetime import datetime

from sqlalchemy import JSON, Boolean, CheckConstraint, DateTime, Float, ForeignKey, Index, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base, Record
from app.models.organisation import Facility, User
from app.models.patients import ConsentRecord, Patient


class Screening(Record, Base):
    __tablename__ = "screenings"
    __table_args__ = (Index("ix_screenings_facility_status", "facility_id", "status"),)
    code: Mapped[str] = mapped_column(String(20), unique=True)
    patient_id: Mapped[str] = mapped_column(ForeignKey("patients.id"), index=True)
    facility_id: Mapped[str] = mapped_column(ForeignKey("facilities.id"), index=True)
    nurse_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    # Chosen by the nurse. Empty until the screening is submitted.
    assigned_doctor_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"), index=True)
    consent_id: Mapped[str] = mapped_column(ForeignKey("consent_records.id"))
    age_at_screening: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(40), index=True, default="draft")
    category: Mapped[str | None] = mapped_column(String(30), index=True)  # symptomatic | high_risk
    eligibility: Mapped[dict | None] = mapped_column(JSON)
    eligibility_at: Mapped[datetime | None] = mapped_column(DateTime)
    red_flags_checked_at: Mapped[datetime | None] = mapped_column(DateTime)
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime)
    audit_selected: Mapped[bool] = mapped_column(Boolean, default=False)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime)
    closed_reason: Mapped[str | None] = mapped_column(Text)
    client_ref: Mapped[str | None] = mapped_column(String(60), unique=True)

    patient: Mapped[Patient] = relationship()
    facility: Mapped[Facility] = relationship()
    nurse: Mapped[User] = relationship(foreign_keys=[nurse_id])
    assigned_doctor: Mapped[User | None] = relationship(foreign_keys=[assigned_doctor_id])
    consent: Mapped[ConsentRecord] = relationship()
    history: Mapped["MedicalHistory | None"] = relationship(cascade="all, delete-orphan")
    symptoms: Mapped["SymptomAssessment | None"] = relationship(cascade="all, delete-orphan")
    emergencies: Mapped[list["EmergencyEscalation"]] = relationship(
        order_by="EmergencyEscalation.created_at", back_populates="screening"
    )
    ecgs: Mapped[list["EcgRecording"]] = relationship(order_by="EcgRecording.sequence", back_populates="screening")
    reviews: Mapped[list["DoctorReview"]] = relationship(order_by="DoctorReview.created_at")
    referral: Mapped["Referral | None"] = relationship(back_populates="screening")  # noqa: F821
    treatment: Mapped[list["TreatmentRecord"]] = relationship(order_by="TreatmentRecord.created_at")  # noqa: F821
    events: Mapped[list["JourneyEvent"]] = relationship(order_by="JourneyEvent.seq")

    @property
    def latest_ecg(self) -> "EcgRecording | None":
        return self.ecgs[-1] if self.ecgs else None


class MedicalHistory(Record, Base):
    __tablename__ = "medical_histories"
    screening_id: Mapped[str] = mapped_column(ForeignKey("screenings.id", ondelete="CASCADE"), unique=True)
    conditions: Mapped[list] = mapped_column(JSON, default=list)
    notes: Mapped[str | None] = mapped_column(Text)
    np_ncd_registered: Mapped[bool] = mapped_column(Boolean, default=False)


class SymptomAssessment(Record, Base):
    __tablename__ = "symptom_assessments"
    screening_id: Mapped[str] = mapped_column(ForeignKey("screenings.id", ondelete="CASCADE"), unique=True)
    symptoms: Mapped[list] = mapped_column(JSON, default=list)
    other: Mapped[str | None] = mapped_column(Text)
    onset: Mapped[str | None] = mapped_column(String(60))

    @property
    def keys(self) -> list[str]:
        return list(self.symptoms) + (["other"] if self.other else [])


class EmergencyEscalation(Record, Base):
    __tablename__ = "emergency_escalations"
    screening_id: Mapped[str] = mapped_column(ForeignKey("screenings.id"), index=True)
    flags: Mapped[list] = mapped_column(JSON, default=list)
    notes: Mapped[str | None] = mapped_column(Text)
    raised_by: Mapped[str] = mapped_column(ForeignKey("users.id"))
    status: Mapped[str] = mapped_column(String(20), default="open", index=True)  # open | resolved
    action_taken: Mapped[str | None] = mapped_column(Text)
    resolved_by: Mapped[str | None] = mapped_column(ForeignKey("users.id"))
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime)
    screening: Mapped[Screening] = relationship(back_populates="emergencies")


class EcgRecording(Record, Base):
    __tablename__ = "ecg_recordings"
    screening_id: Mapped[str] = mapped_column(ForeignKey("screenings.id"), index=True)
    sequence: Mapped[int] = mapped_column(Integer, default=1)
    file_name: Mapped[str] = mapped_column(String(160))
    source: Mapped[str] = mapped_column(String(20))  # upload | demo_fixture
    content_hash: Mapped[str] = mapped_column(String(64), index=True)
    sampling_rate: Mapped[int] = mapped_column(Integer)
    duration_seconds: Mapped[float] = mapped_column(Float)
    leads: Mapped[list] = mapped_column(JSON)
    device: Mapped[str | None] = mapped_column(String(80))
    quality_status: Mapped[str] = mapped_column(String(20))  # good | poor
    quality: Mapped[dict] = mapped_column(JSON)
    recorded_by: Mapped[str] = mapped_column(ForeignKey("users.id"))
    screening: Mapped[Screening] = relationship(back_populates="ecgs")
    inference: Mapped["EcgInference | None"] = relationship(back_populates="ecg")


class ModelVersion(Record, Base):
    __tablename__ = "model_versions"
    name: Mapped[str] = mapped_column(String(80))
    version: Mapped[str] = mapped_column(String(40), unique=True)
    adapter: Mapped[str] = mapped_column(String(30))
    input_shape: Mapped[list | None] = mapped_column(JSON)
    threshold: Mapped[float | None] = mapped_column(Float)
    is_demo: Mapped[bool] = mapped_column(Boolean, default=True)
    notes: Mapped[str | None] = mapped_column(Text)


class EcgInference(Record, Base):
    __tablename__ = "ecg_inferences"
    __table_args__ = (
        CheckConstraint(
            "outcome IS NULL OR outcome IN ('flagged','not_flagged','cannot_read')", name="three_outcomes"
        ),
    )
    ecg_id: Mapped[str] = mapped_column(ForeignKey("ecg_recordings.id"), unique=True)
    model_version_id: Mapped[str | None] = mapped_column(ForeignKey("model_versions.id"))
    status: Mapped[str] = mapped_column(String(20))  # completed | unavailable | paused
    outcome: Mapped[str | None] = mapped_column(String(20), index=True)
    message: Mapped[str] = mapped_column(Text)
    detail: Mapped[dict | None] = mapped_column(JSON)
    ecg: Mapped[EcgRecording] = relationship(back_populates="inference")
    model_version: Mapped[ModelVersion | None] = relationship(lazy="joined")


class DoctorReview(Record, Base):
    __tablename__ = "doctor_reviews"
    screening_id: Mapped[str] = mapped_column(ForeignKey("screenings.id"), index=True)
    doctor_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    decision: Mapped[str] = mapped_column(String(30))
    ai_outcome: Mapped[str | None] = mapped_column(String(20))
    is_override: Mapped[bool] = mapped_column(Boolean, default=False)
    override_reason: Mapped[str | None] = mapped_column(Text)
    notes: Mapped[str | None] = mapped_column(Text)
    doctor: Mapped[User] = relationship(lazy="joined")


class JourneyEvent(Record, Base):
    """Patient timeline shared by all authorised roles."""

    __tablename__ = "journey_events"
    screening_id: Mapped[str] = mapped_column(ForeignKey("screenings.id"), index=True)
    seq: Mapped[int] = mapped_column(Integer)
    step: Mapped[str] = mapped_column(String(40))
    detail: Mapped[str | None] = mapped_column(Text)
    from_status: Mapped[str | None] = mapped_column(String(40))
    to_status: Mapped[str] = mapped_column(String(40))
    actor_role: Mapped[str] = mapped_column(String(30))
    actor_name: Mapped[str] = mapped_column(String(120))

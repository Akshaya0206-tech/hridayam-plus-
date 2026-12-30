"""Referral, scheduling, Echo result, treatment and follow-up."""
from datetime import date, datetime

from sqlalchemy import (
    JSON, Boolean, CheckConstraint, Date, DateTime, Float, ForeignKey, Index, Integer, String, Text, UniqueConstraint, text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base, Record
from app.models.organisation import EchoFacility, User
from app.models.screening import Screening

ACTIVE_APPOINTMENT = "status IN ('booked','completed','missed')"


class Referral(Record, Base):
    __tablename__ = "referrals"
    __table_args__ = (CheckConstraint("priority IN ('P1','P2','P3')", name="priority"),)
    code: Mapped[str] = mapped_column(String(20), unique=True)
    screening_id: Mapped[str] = mapped_column(ForeignKey("screenings.id"), unique=True)
    # A referral cannot exist without the doctor who approved it.
    approved_by: Mapped[str] = mapped_column(ForeignKey("users.id"))
    approved_at: Mapped[datetime] = mapped_column(DateTime)
    echo_facility_id: Mapped[str] = mapped_column(ForeignKey("echo_facilities.id"), index=True)
    priority: Mapped[str] = mapped_column(String(2), index=True)
    suggested_priority: Mapped[str] = mapped_column(String(2))
    priority_reason: Mapped[str | None] = mapped_column(Text)
    target_date: Mapped[date] = mapped_column(Date)
    is_audit: Mapped[bool] = mapped_column(Boolean, default=False)
    notes: Mapped[str | None] = mapped_column(Text)
    # awaiting_booking | booked | missed | completed | cancelled
    status: Mapped[str] = mapped_column(String(20), default="awaiting_booking", index=True)

    screening: Mapped[Screening] = relationship(back_populates="referral")
    doctor: Mapped[User] = relationship(lazy="joined")
    echo_facility: Mapped[EchoFacility] = relationship(lazy="joined")
    appointments: Mapped[list["Appointment"]] = relationship(
        order_by="Appointment.created_at", back_populates="referral"
    )
    result: Mapped["EchoResult | None"] = relationship(back_populates="referral")

    @property
    def current_appointment(self) -> "Appointment | None":
        if self.status == "awaiting_booking":
            return None
        for status in ("booked", "completed", "missed"):
            matches = [a for a in self.appointments if a.status == status]
            if matches:
                return max(matches, key=lambda a: a.slot.starts_at)
        return None


class AppointmentSlot(Record, Base):
    __tablename__ = "appointment_slots"
    __table_args__ = (UniqueConstraint("echo_facility_id", "starts_at"),)
    echo_facility_id: Mapped[str] = mapped_column(ForeignKey("echo_facilities.id"), index=True)
    starts_at: Mapped[datetime] = mapped_column(DateTime, index=True)
    ends_at: Mapped[datetime] = mapped_column(DateTime)
    is_blocked: Mapped[bool] = mapped_column(Boolean, default=False)
    block_reason: Mapped[str | None] = mapped_column(String(200))
    echo_facility: Mapped[EchoFacility] = relationship(lazy="joined")
    appointments: Mapped[list["Appointment"]] = relationship(back_populates="slot")


class Appointment(Record, Base):
    __tablename__ = "appointments"
    # The database itself refuses a second live appointment on a slot.
    __table_args__ = (
        Index(
            "uq_appointments_live_slot", "slot_id", unique=True,
            sqlite_where=text(ACTIVE_APPOINTMENT), postgresql_where=text(ACTIVE_APPOINTMENT),
        ),
        CheckConstraint("status IN ('booked','completed','missed','cancelled','rescheduled')", name="status"),
    )
    referral_id: Mapped[str] = mapped_column(ForeignKey("referrals.id"), index=True)
    slot_id: Mapped[str] = mapped_column(ForeignKey("appointment_slots.id"), index=True)
    status: Mapped[str] = mapped_column(String(20), default="booked", index=True)
    booked_by: Mapped[str] = mapped_column(ForeignKey("users.id"))
    change_reason: Mapped[str | None] = mapped_column(Text)
    reschedule_requested: Mapped[bool] = mapped_column(Boolean, default=False)
    referral: Mapped[Referral] = relationship(back_populates="appointments")
    slot: Mapped[AppointmentSlot] = relationship(back_populates="appointments", lazy="joined")


class EchoResult(Record, Base):
    __tablename__ = "echo_results"
    __table_args__ = (CheckConstraint("ef_percent >= 5 AND ef_percent <= 85", name="ef_range"),)
    referral_id: Mapped[str] = mapped_column(ForeignKey("referrals.id"), unique=True)
    appointment_id: Mapped[str] = mapped_column(ForeignKey("appointments.id"))
    physician_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    exam_date: Mapped[date] = mapped_column(Date)
    ef_percent: Mapped[float] = mapped_column(Float)
    findings: Mapped[str] = mapped_column(Text)
    # Chosen by the physician. Never derived from ef_percent.
    interpretation: Mapped[str] = mapped_column(String(30))  # low_ef | normal_ef | other_abnormality | inconclusive
    recommendations: Mapped[str | None] = mapped_column(Text)
    report_name: Mapped[str | None] = mapped_column(String(160))
    report_path: Mapped[str | None] = mapped_column(String(200))
    status: Mapped[str] = mapped_column(String(10), default="draft")  # draft | final
    finalised_at: Mapped[datetime | None] = mapped_column(DateTime)
    referral: Mapped[Referral] = relationship(back_populates="result")
    physician: Mapped[User] = relationship(lazy="joined")


class TreatmentRecord(Record, Base):
    __tablename__ = "treatment_records"
    screening_id: Mapped[str] = mapped_column(ForeignKey("screenings.id"), index=True)
    doctor_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    treatment_started: Mapped[bool] = mapped_column(Boolean, default=False)
    plan: Mapped[str] = mapped_column(Text)
    next_review_date: Mapped[date | None] = mapped_column(Date)
    doctor: Mapped[User] = relationship(lazy="joined")


class FollowUpTask(Record, Base):
    __tablename__ = "follow_up_tasks"
    screening_id: Mapped[str] = mapped_column(ForeignKey("screenings.id"), index=True)
    asha_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    kind: Mapped[str] = mapped_column(String(30))  # attend_echo | missed_echo | after_result
    status: Mapped[str] = mapped_column(String(20), default="open", index=True)  # open | completed | cancelled
    due_date: Mapped[date] = mapped_column(Date)
    instructions: Mapped[str] = mapped_column(Text)
    template_key: Mapped[str] = mapped_column(String(40))
    # Medical Officer whose decision authorised this patient-facing message.
    authorised_by: Mapped[str] = mapped_column(ForeignKey("users.id"))
    is_escalated: Mapped[bool] = mapped_column(Boolean, default=False)
    version: Mapped[int] = mapped_column(Integer, default=1)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime)
    screening: Mapped[Screening] = relationship()
    asha: Mapped[User] = relationship(foreign_keys=[asha_id], lazy="joined")
    actions: Mapped[list["FollowUpAction"]] = relationship(order_by="FollowUpAction.created_at")


class FollowUpAction(Record, Base):
    __tablename__ = "follow_up_actions"
    task_id: Mapped[str] = mapped_column(ForeignKey("follow_up_tasks.id"), index=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    action: Mapped[str] = mapped_column(String(40))
    note: Mapped[str | None] = mapped_column(Text)
    recorded_offline: Mapped[bool] = mapped_column(Boolean, default=False)
    payload: Mapped[dict | None] = mapped_column(JSON)

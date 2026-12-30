"""Roles, users, districts and facilities."""
from datetime import datetime

from sqlalchemy import JSON, Boolean, CheckConstraint, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base, Record


class Role(Base):
    __tablename__ = "roles"
    code: Mapped[str] = mapped_column(String(30), primary_key=True)
    name: Mapped[str] = mapped_column(String(80))


class User(Record, Base):
    __tablename__ = "users"
    email: Mapped[str] = mapped_column(String(160), unique=True)
    staff_id: Mapped[str] = mapped_column(String(30), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    phone: Mapped[str | None] = mapped_column(String(20))
    password_hash: Mapped[str] = mapped_column(String(100))
    role_code: Mapped[str] = mapped_column(ForeignKey("roles.code"), index=True)
    language: Mapped[str] = mapped_column(String(5), default="en")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime)

    role: Mapped[Role] = relationship(lazy="joined")
    assignments: Mapped[list["FacilityAssignment"]] = relationship(
        back_populates="user", lazy="selectin", cascade="all, delete-orphan"
    )

    @property
    def facility_ids(self) -> list[str]:
        return [a.facility_id for a in self.assignments]


class RevokedToken(Base):
    __tablename__ = "revoked_tokens"
    jti: Mapped[str] = mapped_column(String(36), primary_key=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime, index=True)


class District(Record, Base):
    __tablename__ = "districts"
    name: Mapped[str] = mapped_column(String(80), unique=True)
    code: Mapped[str] = mapped_column(String(10), unique=True)
    facilities: Mapped[list["Facility"]] = relationship(back_populates="district")


class Facility(Record, Base):
    __tablename__ = "facilities"
    __table_args__ = (CheckConstraint("type IN ('PHC','CHC','DH')", name="facility_type"),)
    name: Mapped[str] = mapped_column(String(120), unique=True)
    code: Mapped[str] = mapped_column(String(20), unique=True)
    type: Mapped[str] = mapped_column(String(5), index=True)
    district_id: Mapped[str] = mapped_column(ForeignKey("districts.id"), index=True)
    address: Mapped[str | None] = mapped_column(String(200))
    opens_at: Mapped[str] = mapped_column(String(5), default="09:00")
    closes_at: Mapped[str] = mapped_column(String(5), default="16:00")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    ecg_device: Mapped[str | None] = mapped_column(String(80))
    ecg_working: Mapped[bool] = mapped_column(Boolean, default=True)
    equipment_notes: Mapped[str | None] = mapped_column(Text)
    ai_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    ai_pause_reason: Mapped[str | None] = mapped_column(Text)
    ai_changed_at: Mapped[datetime | None] = mapped_column(DateTime)

    district: Mapped[District] = relationship(back_populates="facilities", lazy="joined")
    echo: Mapped["EchoFacility | None"] = relationship(back_populates="facility", lazy="joined")
    echo_links: Mapped[list["FacilityEchoLink"]] = relationship(
        foreign_keys="FacilityEchoLink.phc_id",
        order_by="FacilityEchoLink.rank",
        lazy="selectin",
        cascade="all, delete-orphan",
    )


class FacilityAssignment(Record, Base):
    __tablename__ = "facility_assignments"
    __table_args__ = (UniqueConstraint("user_id", "facility_id"),)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    facility_id: Mapped[str] = mapped_column(ForeignKey("facilities.id"), index=True)
    user: Mapped[User] = relationship(back_populates="assignments")
    facility: Mapped[Facility] = relationship(lazy="joined")


class EchoFacility(Record, Base):
    """Echocardiography service hosted by a CHC or district hospital."""

    __tablename__ = "echo_facilities"
    __table_args__ = (CheckConstraint("daily_slots >= 0 AND daily_slots <= 200", name="daily_slots"),)
    facility_id: Mapped[str] = mapped_column(ForeignKey("facilities.id"), unique=True)
    daily_slots: Mapped[int] = mapped_column(Integer, default=8)
    slot_minutes: Mapped[int] = mapped_column(Integer, default=30)
    equipment_status: Mapped[str] = mapped_column(String(20), default="working")  # working | maintenance
    facility: Mapped[Facility] = relationship(back_populates="echo", lazy="joined")


class FacilityEchoLink(Record, Base):
    __tablename__ = "facility_echo_links"
    __table_args__ = (UniqueConstraint("phc_id", "echo_facility_id"),)
    phc_id: Mapped[str] = mapped_column(ForeignKey("facilities.id"), index=True)
    echo_facility_id: Mapped[str] = mapped_column(ForeignKey("echo_facilities.id"), index=True)
    rank: Mapped[int] = mapped_column(Integer, default=1)
    echo_facility: Mapped[EchoFacility] = relationship(lazy="joined")


class SystemSetting(Record, Base):
    __tablename__ = "system_settings"
    key: Mapped[str] = mapped_column(String(60), unique=True)
    value: Mapped[dict] = mapped_column(JSON)

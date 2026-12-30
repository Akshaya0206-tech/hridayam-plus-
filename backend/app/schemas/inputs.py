"""Request bodies. Unknown fields are rejected so nobody can smuggle in e.g. a role or status."""
from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

from app.core.rules import clinical_rules

Text = Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)]
Reason = Annotated[str, StringConstraints(strip_whitespace=True, min_length=5, max_length=1000)]
Short = Annotated[str, StringConstraints(strip_whitespace=True, min_length=2, max_length=120)]
Phone = Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^[6-9]\d{9}$")]
Clock = Annotated[str, StringConstraints(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")]
Language = Literal["en", "ta", "hi", "te"]
Gender = Literal["female", "male", "other"]
Priority = Literal["P1", "P2", "P3"]
Role = Literal["nurse", "medical_officer", "echo_doctor", "asha", "programme_officer"]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


def _known(section: str, values: list[str]) -> list[str]:
    allowed = {i["key"] for i in clinical_rules()[section]}
    if unknown := set(values) - allowed:
        raise ValueError(f"unknown item: {', '.join(sorted(unknown))}")
    return sorted(set(values))


# --- accounts ---
class LoginIn(Input):
    identifier: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=160)]
    password: Annotated[str, StringConstraints(min_length=1, max_length=72)]


class DemoLoginIn(Input):
    email: str


class ProfileIn(Input):
    language: Language


class PasswordIn(Input):
    current_password: str
    new_password: Annotated[str, StringConstraints(min_length=10, max_length=72)]


class UserIn(Input):
    name: Short
    email: Annotated[str, StringConstraints(strip_whitespace=True, to_lower=True, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$", max_length=160)]
    staff_id: Annotated[str, StringConstraints(strip_whitespace=True, to_upper=True, pattern=r"^[A-Za-z0-9-]{3,30}$")]
    phone: Phone | None = None
    role: Role
    password: Annotated[str, StringConstraints(min_length=10, max_length=72)]
    facility_ids: list[str] = []


class UserUpdateIn(Input):
    name: Short | None = None
    phone: Phone | None = None
    is_active: bool | None = None
    facility_ids: list[str] | None = None


# --- screening ---
class IdentityIn(Input):
    full_name: Short
    phone: Phone | None = None
    village: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] | None = None
    preferred_language: Language = "ta"
    np_ncd_id: Annotated[str, StringConstraints(strip_whitespace=True, max_length=40)] | None = None


class ConsentIn(Input):
    given: bool
    method: Literal["verbal", "written", "thumbprint"] = "verbal"


class ScreeningIn(Input):
    consent: ConsentIn
    age: int = Field(ge=0, le=120)
    gender: Gender
    patient_id: str | None = None
    facility_id: str | None = Field(None, description="PHC where the patient is seen. Defaults to the nurse's own PHC.")
    identity: IdentityIn | None = None
    client_ref: Annotated[str, StringConstraints(max_length=60)] | None = None


class AssessmentIn(Input):
    conditions: list[str] = []
    history_notes: Text | None = None
    np_ncd_registered: bool = False
    symptoms: list[str] = []
    other_symptom: Text | None = None
    onset: Annotated[str, StringConstraints(max_length=60)] | None = None

    @field_validator("conditions")
    @classmethod
    def _conditions(cls, v):
        return _known("history", v)

    @field_validator("symptoms")
    @classmethod
    def _symptoms(cls, v):
        return _known("symptoms", v)


class RedFlagIn(Input):
    flags: list[str]
    notes: Text | None = None

    @field_validator("flags")
    @classmethod
    def _flags(cls, v):
        return _known("red_flags", v)


class SubmitIn(Input):
    doctor_id: str


class DemoEcgIn(Input):
    key: str


class ReasonIn(Input):
    reason: Reason


class OptionalReasonIn(Input):
    reason: Text | None = None


class ReviewIn(Input):
    decision: Literal["approve_referral", "normal_pathway", "repeat_ecg", "urgent"]
    notes: Text | None = None
    override_reason: Text | None = None
    priority: Priority | None = None
    priority_reason: Text | None = None


class ResolveEmergencyIn(Input):
    outcome: Literal["managed", "resume"]
    action_taken: Reason


class TreatmentIn(Input):
    treatment_started: bool
    plan: Reason
    next_review_date: date | None = None
    request_asha_follow_up: bool = True


# --- scheduling ---
class BookIn(Input):
    slot_id: str


class RescheduleIn(Input):
    slot_id: str
    reason: Reason


class SlotBlockIn(Input):
    blocked: bool
    reason: Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)] | None = None


class EchoResultIn(Input):
    exam_date: date
    ef_percent: float = Field(ge=5, le=85, description="Measured ejection fraction, percent")
    findings: Reason
    interpretation: Literal["low_ef", "normal_ef", "other_abnormality", "inconclusive"]
    recommendations: Text | None = None


class FollowUpIn(Input):
    action: Literal["contacted", "reminder_delivered", "contact_failed", "transport_difficulty", "patient_unavailable",
                    "request_reschedule", "completed", "escalate"]
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None = None
    base_version: int | None = None


# --- administration ---
class FacilityIn(Input):
    name: Short
    code: Annotated[str, StringConstraints(strip_whitespace=True, to_upper=True, pattern=r"^[A-Za-z0-9-]{3,20}$")]
    type: Literal["PHC", "CHC", "DH"]
    district_id: str
    address: Text | None = None
    opens_at: Clock = "09:00"
    closes_at: Clock = "16:00"
    ecg_device: Annotated[str, StringConstraints(max_length=80)] | None = None


class FacilityUpdateIn(Input):
    name: Short | None = None
    address: Text | None = None
    opens_at: Clock | None = None
    closes_at: Clock | None = None
    is_active: bool | None = None
    ecg_device: Annotated[str, StringConstraints(max_length=80)] | None = None
    ecg_working: bool | None = None
    equipment_notes: Text | None = None


class EchoServiceIn(Input):
    daily_slots: int = Field(ge=0, le=60)
    slot_minutes: Literal[15, 20, 30, 45, 60] = 30
    equipment_status: Literal["working", "maintenance"] = "working"


class EchoLinksIn(Input):
    echo_facility_ids: list[str] = Field(description="In order of preference")


class AiSwitchIn(Input):
    enabled: bool
    reason: Reason


class PolicyIn(Input):
    max_additional_per_phc: int = Field(ge=0, le=20)
    symptomatic_per_phc: int = Field(ge=1, le=100)
    expected_flag_rate: float = Field(gt=0, le=1)
    audit_reserve: float = Field(ge=0, le=0.5)
    horizon_days: int = Field(ge=7, le=30)
    warning_utilisation: float = Field(gt=0, le=1)


class SimulationIn(Input):
    phcs: int = Field(1000, ge=1, le=50000)
    screenings_per_phc: float = Field(8, ge=0, le=200)
    echo_capacity: int = Field(2000, ge=0, le=200000)
    prevalence: float = Field(0.0693, ge=0, le=1)
    sensitivity: float = Field(0.863, ge=0, le=1)
    specificity: float = Field(0.857, ge=0, le=1)
    audit_fraction: float = Field(0.02, ge=0, le=1)


class CostIn(Input):
    phcs: int = Field(1000, ge=1, le=50000)
    working_days: int = Field(300, ge=1, le=366)
    ecgs_per_phc_day: float = Field(8, ge=0, le=500)
    echos_per_day: float = Field(1672, ge=0, le=200000)
    follow_ups_per_day: float = Field(1543, ge=0, le=200000)
    echo_unit_cost: float = Field(400, ge=0, le=100000)
    ecg_consumable_cost: float = Field(15, ge=0, le=10000)
    ai_cost_per_ecg: float = Field(15, ge=0, le=10000)
    asha_cost_per_follow_up: float = Field(100, ge=0, le=10000)
    training_per_phc: float = Field(15000, ge=0, le=10000000)
    equipment_per_phc: float = Field(20000, ge=0, le=10000000)
    administration_annual: float = Field(15500000, ge=0, le=10**11)


# --- guidelines and sync ---
class SearchIn(Input):
    query: Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=300)]


class DraftNoteIn(Input):
    """Only de-identified facts are accepted."""

    age: int = Field(ge=18, le=120)
    gender: Gender
    conditions: list[Annotated[str, StringConstraints(max_length=80)]] = Field(default=[], max_length=12)
    symptoms: list[Annotated[str, StringConstraints(max_length=80)]] = Field(default=[], max_length=12)


class SyncItemIn(Input):
    client_ref: Annotated[str, StringConstraints(min_length=8, max_length=60)]
    kind: Literal["screening_draft", "follow_up_action", "booking_request"]
    recorded_at: datetime | None = None
    payload: dict


class SyncBatchIn(Input):
    items: list[SyncItemIn] = Field(max_length=50)

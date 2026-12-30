export type Role = 'nurse' | 'medical_officer' | 'echo_doctor' | 'asha' | 'programme_officer'
export type Language = 'en' | 'ta' | 'hi' | 'te'
export type Priority = 'P1' | 'P2' | 'P3'
export type Outcome = 'flagged' | 'not_flagged' | 'cannot_read'

export interface Page<T> { items: T[]; total: number; page: number; page_size: number }
export interface List<T> { items: T[] }

export interface User {
  id: string; name: string; email: string; staff_id: string; phone: string | null; role: Role; role_name: string
  language: Language; is_active: boolean; last_login_at: string | null; facilities: { id: string; name: string; type: string }[]
}
export interface Patient {
  id: string; code: string; age: number; gender: string; name: string | null; phone: string | null; village: string | null
  preferred_language: Language | null; np_ncd_id: string | null
}
export interface RuleItem { key: string; label: string }
export interface ClinicalRules {
  minimum_age: number; red_flags: RuleItem[]; symptoms: RuleItem[]; history: RuleItem[]
  priority_targets_days: Record<Priority, number>; statuses: Record<string, string>
}
export interface AiResult {
  status: 'completed' | 'unavailable' | 'paused' | 'with_doctor'; outcome: Outcome | null; message: string; simulated: boolean
  model: { name: string; version: string } | null; created_at: string
}
export interface Ecg {
  id: string; sequence: number; file_name: string; source: string; sampling_rate: number; duration_seconds: number; leads: string[]
  device: string | null; quality_status: 'good' | 'poor'; quality: { bad_leads: string[]; lead_issues: Record<string, string[]> }
  created_at: string; ai: AiResult | null
}
export interface Appointment {
  id: string; status: string; slot_id: string; starts_at: string; ends_at: string; facility: string; reschedule_requested: boolean; change_reason: string | null
}
export interface AppointmentRow extends Appointment {
  referral_id: string; referral_code: string; priority: Priority; target_date: string; screening_code: string; patient: Patient; from_facility: string
}
export interface EchoResult {
  id: string; exam_date: string; ef_percent: number; findings: string; interpretation: string; recommendations: string | null
  report_name: string | null; status: 'draft' | 'final'; finalised_at: string | null; physician: string
}
export interface Referral {
  id: string; code: string; status: string; priority: Priority; suggested_priority: Priority; priority_reason: string | null; target_date: string
  approved_at: string; approved_by: string; notes: string | null; is_audit: boolean; echo_facility: string; from_facility: string
  screening_id: string; screening_code: string; screening_status: string; patient: Patient; appointment: Appointment | null
  appointments: Appointment[]; result: EchoResult | null
}
export interface ScreeningRow {
  id: string; code: string; status: string; status_label: string; created_at: string; submitted_at: string | null; category: string | null; age: number
  patient: Patient; facility: string; facility_id: string; assigned_doctor: { id: string; name: string } | null; ai_outcome: Outcome | null; ecg_count: number; audit_selected: boolean; priority: Priority | null; referral_id: string | null
}
export interface JourneyEvent { id: string; step: string; detail: string | null; status: string; actor_role: Role; actor: string; created_at: string }
/** `done` is set by the server only when a recorded event confirms the stage. */
export interface JourneyStage { key: string; name: string; state: 'done' | 'current' | 'pending' | 'on_hold' | 'not_needed'; at: string | null; actor: string | null; actor_role: Role | null }
export interface Journey { id: string; code: string; status: string; status_label: string; facility: string; created_at: string; events: JourneyEvent[]; stages: JourneyStage[] }
export interface Emergency {
  id: string; status: string; flags: string[]; notes: string | null; action_taken: string | null; created_at: string; resolved_at: string | null
}
export interface Screening extends ScreeningRow {
  nurse: string; consent: { method: string; recorded_at: string; withdrawn_at: string | null }
  history: { conditions: RuleItem[]; notes: string | null; np_ncd_registered: boolean } | null
  symptoms: { items: RuleItem[]; other: string | null; onset: string | null } | null
  red_flags_checked_at: string | null
  eligibility: { eligible: boolean; category: string | null; code: string; reason: string } | null
  emergencies: Emergency[]; ecgs: Ecg[]; suggested_priority: { priority: Priority; reason: string } | null
  reviews: { id: string; decision: string; ai_outcome: Outcome | null; is_override: boolean; override_reason: string | null; notes: string | null; doctor: string; created_at: string }[]
  referral: Referral | null
  treatment: { id: string; treatment_started: boolean; plan: string; next_review_date: string | null; doctor: string; created_at: string }[]
  events: JourneyEvent[]; stages: JourneyStage[]; closed_reason: string | null; actions: string[]
}
export interface SlotOptions {
  target_date: string; priority: Priority; shortage: boolean
  facilities: { echo_facility_id: string; name: string; rank: number; equipment_status: string; slots: { id: string; starts_at: string; within_target: boolean }[] }[]
}
export interface Slot {
  id: string; starts_at: string; ends_at: string; is_blocked: boolean; block_reason: string | null; facility: string; is_past: boolean; appointment: AppointmentRow | null
}
export interface Task {
  id: string; kind: 'attend_echo' | 'missed_echo' | 'after_result'; status: 'open' | 'completed' | 'cancelled'; due_date: string; instructions: string; version: number
  is_escalated: boolean; completed_at: string | null; screening_code: string; phc: string; asha: string; patient_name: string; phone: string | null; village: string | null
  appointment: { starts_at: string; facility: string; address: string | null; status: string; reschedule_requested: boolean } | null; last_action: string | null
}
export interface TaskDetail extends Task {
  journey: Journey
  actions: { id: string; label: string; note: string | null; offline: boolean; created_at: string }[]
  preferred_language: Language; message_preview: Record<Language, string>
}
export interface Notice { id: string; kind: string; severity: 'info' | 'warning' | 'urgent'; title: string; body: string; link: string | null; read_at: string | null; created_at: string }
export interface Facility {
  id: string; name: string; code: string; type: 'PHC' | 'CHC' | 'DH'; district_id: string; district: string; address: string | null; opens_at: string; closes_at: string
  is_active: boolean; ecg_device: string | null; ecg_working: boolean; equipment_notes: string | null; ai_enabled: boolean; ai_pause_reason: string | null
  ai_changed_at: string | null; echo: { id: string; daily_slots: number; slot_minutes: number; equipment_status: string } | null
  echo_links: { echo_facility_id: string; name: string; rank: number }[]
}
export interface District { id: string; name: string; code: string; phcs: number; chcs: number; hospitals: number }
export interface Allowance { allowance: number; used: number; remaining: number; echo_facility: string | null; echo_remaining_slots: number; note: string }
export interface CapacityRow {
  echo_facility_id: string; name: string; district: string; horizon_days: number; working_days: number; linked_phcs: number; total_slots: number; booked_slots: number
  remaining_slots: number; backlog: number; daily_slots: number; equipment_status: string; max_additional_per_phc: number; warnings: string[]; audit_reserved: number
  expected_symptomatic_demand: number; spare_slots: number; shortage: number; allowance_per_phc: number; committed_utilisation: number; booked_utilisation: number; slot_minutes?: number
}
export interface Counts {
  screened: number; registered: number; flagged: number; referrals: number; echo_completed: number; confirmed_low_ef: number; treatment_started: number; missed: number; emergencies: number
}

import type { Outcome, Priority } from '../types'
import { OUTCOME, REFERRAL_STATUS } from '../utils/format'
import { Badge, type Tone } from './ui'

const STATUS_TONE: Record<string, Tone> = {
  emergency: 'bad', appointment_missed: 'bad', awaiting_review: 'warn', repeat_ecg: 'warn', referral_approved: 'warn', eligible: 'warn', ecg_recorded: 'warn',
  result_returned: 'info', echo_booked: 'info', follow_up: 'info', closed: 'good', normal_pathway: 'good',
}
export const StatusBadge = ({ status, label }: { status: string; label: string }) => <Badge tone={STATUS_TONE[status] ?? 'neutral'}>{label}</Badge>

const REFERRAL_TONE: Record<string, Tone> = { awaiting_booking: 'warn', booked: 'info', missed: 'bad', completed: 'good' }
export const ReferralBadge = ({ status }: { status: string }) => <Badge tone={REFERRAL_TONE[status] ?? 'neutral'}>{REFERRAL_STATUS[status] ?? status}</Badge>

const PRIORITY: Record<Priority, string> = { P1: 'border-ink bg-ink text-white', P2: 'border-ink text-ink', P3: 'border-rule text-ink' }
export const PriorityBadge = ({ priority }: { priority: Priority }) => <span className={`inline-block rounded border px-1.5 text-xs leading-5 font-semibold tabular-nums ${PRIORITY[priority]}`}>{priority}</span>

const OUTCOME_TONE: Record<Outcome, Tone> = { flagged: 'warn', not_flagged: 'neutral', cannot_read: 'bad' }
export const OutcomeBadge = ({ outcome }: { outcome: Outcome | null }) => (outcome ? <Badge tone={OUTCOME_TONE[outcome]}>{OUTCOME[outcome]}</Badge> : <span className="text-muted">No result</span>)

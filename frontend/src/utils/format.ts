import type { Outcome } from '../types'

const locale = 'en-IN'
const parse = (v: string) => new Date(v.length === 10 ? `${v}T00:00:00` : v)

export const date = (v?: string | null) => (v ? parse(v).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' }) : '-')
export const shortDate = (v: string) => parse(v).toLocaleDateString(locale, { day: 'numeric', month: 'short' })
export const time = (v: string) => parse(v).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
export const dateTime = (v?: string | null) => (v ? `${shortDate(v)}, ${time(v)}` : '-')
export const weekday = (v: string) => parse(v).toLocaleDateString(locale, { weekday: 'short', day: 'numeric', month: 'short' })
export const percent = (v: number | null | undefined, digits = 0) => (v === null || v === undefined ? '-' : `${(v * 100).toFixed(digits)}%`)
export const number = (v: number) => v.toLocaleString(locale)
export const isoDate = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)
export const today = () => isoDate(new Date())
export const title = (v: string) => (v.charAt(0).toUpperCase() + v.slice(1)).replaceAll('_', ' ')

export const OUTCOME: Record<Outcome, string> = { flagged: 'Flagged', not_flagged: 'Not flagged', cannot_read: 'Cannot read' }
export const DECISION: Record<string, string> = {
  approve_referral: 'Echo referral approved', normal_pathway: 'Normal clinical pathway', repeat_ecg: 'Repeat ECG requested', urgent: 'Escalated for urgent assessment',
}
export const INTERPRETATION: Record<string, string> = {
  low_ef: 'Reduced pumping function (low EF)', normal_ef: 'Normal pumping function', other_abnormality: 'Other abnormality', inconclusive: 'Inconclusive',
}
export const REFERRAL_STATUS: Record<string, string> = {
  awaiting_booking: 'Needs booking', booked: 'Booked', missed: 'Missed', completed: 'Completed', cancelled: 'Cancelled',
}
export const TASK_KIND: Record<string, string> = { attend_echo: 'Echo reminder', missed_echo: 'Missed Echo', after_result: 'PHC visit needed' }

import { Alert } from '../../components/ui'
import type { Screening } from '../../types'

const STEPS: Record<string, [title: string, text: string]> = {
  awaiting_review: ['Your next step: decide', 'Check the patient details and ECG below, then record your decision.'],
  referral_approved: ['Your next step: book the Echo', 'Choose a time below before the patient leaves.'],
  appointment_missed: ['Your next step: rebook the Echo', 'The patient missed the scan. The ASHA worker is contacting them.'],
  result_returned: ['Your next step: plan treatment', 'Read the Echo result, then record the treatment or next action.'],
  repeat_ecg: ['Waiting for the nurse', 'A new ECG was requested. The patient returns to your list when it is sent.'],
  echo_booked: ['Waiting for the Echo', 'You will be notified when the result is ready.'],
}
export function NextStep({ s }: { s: Screening }) {
  const step = STEPS[s.status]
  if (!step) return null
  return <Alert tone="info" title={step[0]} className="mb-4">{step[1]}</Alert>
}

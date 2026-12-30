import { Alert, Badge, Card, Facts } from '../../components/ui'
import type { Screening } from '../../types'
import { date, dateTime, DECISION, INTERPRETATION, title } from '../../utils/format'

export function PatientFacts({ s, narrow }: { s: Screening; narrow?: boolean }) {
  const list = (items: { label: string }[] | undefined, other?: string | null) => [...(items ?? []).map((i) => i.label), ...(other ? [other] : [])].join(', ')
  return (
      <Facts columns={narrow ? 1 : 3} items={[
        ['Name', s.patient.name ?? 'Not recorded'], ['Patient ID', s.patient.code], ['Age and gender', `${s.age} years, ${title(s.patient.gender)}`], ['PHC', s.facility],
        ['Mobile number', s.patient.phone], ['Name of area', s.patient.village], ['Sent to', s.assigned_doctor?.name],
        ['History', s.history ? list(s.history.conditions) || 'None recorded' : 'Not recorded yet'], ['Symptoms', s.symptoms ? list(s.symptoms.items, s.symptoms.other) || 'None reported' : 'Not recorded yet'],
        ['Notes', s.history?.notes], ['NP-NCD register', s.history ? (s.history.np_ncd_registered ? 'Registered' : 'Not registered') : null],
        ['Consent', `${title(s.consent.method)}, ${dateTime(s.consent.recorded_at)}`], ['Eligibility', s.eligibility?.reason],
      ]} />
  )
}
export const PatientCard = ({ s }: { s: Screening }) => <Card title="Patient and screening"><PatientFacts s={s} /></Card>

export function ReviewsCard({ s }: { s: Screening }) {
  if (!s.reviews.length) return null
  return (
    <Card title="Medical Officer decisions">
      <ul className="space-y-3">
        {s.reviews.map((r) => (
          <li key={r.id}>
            <div className="flex flex-wrap items-center gap-2 font-medium">{DECISION[r.decision]}{r.is_override && <Badge tone="warn">Overrides AI suggestion</Badge>}</div>
            {r.override_reason && <p>Reason: {r.override_reason}</p>}
            {r.notes && <p className="text-muted">{r.notes}</p>}
            <p className="text-xs text-muted">{r.doctor}, {dateTime(r.created_at)}</p>
          </li>
        ))}
      </ul>
    </Card>
  )
}

export function ResultCard({ s, onReport }: { s: Pick<Screening, 'referral'>; onReport?: () => void }) {
  const r = s.referral?.result
  if (!r) return null
  return (
    <Card title="Echo result" action={<Badge tone={r.status === 'final' ? 'good' : 'warn'}>{r.status === 'final' ? 'Final' : 'Draft'}</Badge>}>
      <Facts items={[
        ['Measured EF', <span className="text-lg font-semibold">{r.ef_percent}%</span>], ['Physician interpretation', INTERPRETATION[r.interpretation]], ['Findings', r.findings], ['Recommendations', r.recommendations],
        ['Examined', date(r.exam_date)], ['Physician', r.physician],
        ['Report', r.report_name && onReport ? <button type="button" className="text-brand underline" onClick={onReport}>{r.report_name}</button> : r.report_name],
      ]} />
    </Card>
  )
}

export function TreatmentCard({ s }: { s: Screening }) {
  if (!s.treatment.length) return null
  return (
    <Card title="Treatment and next action">
      <ul className="space-y-3">
        {s.treatment.map((t) => (
          <li key={t.id}>
            <Badge tone={t.treatment_started ? 'good' : 'neutral'}>{t.treatment_started ? 'Treatment started' : 'No treatment started'}</Badge>
            <p className="mt-1">{t.plan}</p>
            <p className="text-xs text-muted">{t.doctor}, {dateTime(t.created_at)}{t.next_review_date && `. Next review ${date(t.next_review_date)}`}</p>
          </li>
        ))}
      </ul>
    </Card>
  )
}

export function EmergencyNote({ s }: { s: Screening }) {
  const open = s.emergencies.find((e) => e.status === 'open')
  const last = s.emergencies.at(-1)
  if (open) {
    return (
      <Alert tone="bad" title="Urgent clinical assessment needed" className="mb-4">
        <p>{open.flags.join('; ')}</p>{open.notes && <p>{open.notes}</p>}
        <p className="mt-1">Routine AI screening and Echo scheduling are stopped. Follow the facility's emergency procedure now.</p>
      </Alert>
    )
  }
  return last ? <Alert tone="neutral" title="Earlier emergency escalation, resolved" className="mb-4">{last.flags.join('; ')}. {last.action_taken}</Alert> : null
}

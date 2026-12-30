import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { StatusBadge } from '../../components/badges'
import { toast } from '../../components/toast'
import { Button, Card, Confirm, Load, PageHeader } from '../../components/ui'
import { AiPanel, EcgPanel } from '../../features/ecg/EcgPanel'
import { ReferralCard } from '../../features/referrals/ReferralCard'
import { JourneyStrip, Timeline } from '../../features/screening/Journey'
import { EmergencyNote, PatientFacts, ResultCard, ReviewsCard, TreatmentCard } from '../../features/screening/ScreeningFacts'
import { WithdrawButton } from '../../features/screening/Withdraw'
import { useAction, useGet } from '../../hooks'
import { api } from '../../services/api'
import type { List, Patient, Screening, ScreeningRow, Task } from '../../types'
import { dateTime, shortDate, TASK_KIND, title } from '../../utils/format'
import { DecisionPanel } from './DecisionPanel'
import { NextStep } from './NextStep'
import { Resolve } from './Emergencies'
import { TreatmentPanel } from './TreatmentPanel'

export function ReviewPage() {
  const { id } = useParams()
  const query = useGet<Screening>(`/screenings/${id}`, { refetchInterval: 20_000 })
  return <Load query={query}>{(s) => <Review key={s.id} s={s} />}</Load>
}

function Review({ s }: { s: Screening }) {
  const [resolving, setResolving] = useState(false)
  const can = (a: string) => s.actions.includes(a)
  const report = () => void api.download(`/referrals/${s.referral!.id}/result/report`, s.referral!.result!.report_name!).catch(toast.error)
  const toBook = ['referral_approved', 'appointment_missed'].includes(s.status)
  const referral = s.referral && <ReferralCard referral={s.referral} screening={s} canBook={can('book') || can('reschedule')} allowWaitlist />
  const previous = <PreviousScreenings patientId={s.patient.id} current={s.id} />
  return (
    <>
      <PageHeader title={s.patient.name ?? 'Name not recorded'} note={<span className="flex flex-wrap items-center gap-x-4 gap-y-1"><span className="tabular-nums">{s.code}</span><span>{s.age} years, {title(s.patient.gender)}</span><StatusBadge status={s.status} label={s.status_label} /></span>}><WithdrawButton s={s} /></PageHeader>
      <EmergencyNote s={s} />
      {can('resolve_emergency_close') && <div className="mb-4"><Button variant="danger" onClick={() => setResolving(true)}>Record urgent assessment</Button></div>}
      {resolving && <Resolve row={{ screening_id: s.id, screening_code: s.code }} onClose={() => setResolving(false)} />}
      <NextStep s={s} />
      {/* Three panels: who the patient is, what the ECG shows, what the doctor decides. */}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[15rem_minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-5 lg:col-span-2 xl:col-span-1">
          <Card title="Patient information"><div className="xl:hidden"><PatientFacts s={s} /></div><div className="max-xl:hidden"><PatientFacts s={s} narrow /></div></Card>
          <div className="max-xl:hidden">{previous}</div>
        </div>
        <div className="min-w-0 space-y-5">
          <ResultCard s={s} onReport={report} />
          <EcgPanel ecgs={s.ecgs} showAi={false} />
          <TreatmentCard s={s} />
          {!toBook && referral}
          <ReviewsCard s={s} />
          {s.referral && <FollowUps screeningId={s.id} />}
        </div>
        <div className="min-w-0 space-y-5">
          <AiPanel ecgs={s.ecgs} />
          {can('approve_referral') && <DecisionPanel s={s} />}
          {can('record_treatment') && s.status === 'result_returned' && <TreatmentPanel s={s} />}
          {can('close') && <ClosePanel s={s} />}
          {toBook && referral}
          {can('record_treatment') && s.status !== 'result_returned' && <TreatmentPanel s={s} />}
        </div>
      </div>
      <div className="mt-6"><JourneyStrip stages={s.stages} statusLabel={s.status_label} /></div>
      <div className="space-y-5"><Timeline events={s.events} /><div className="xl:hidden">{previous}</div></div>
    </>
  )
}

function PreviousScreenings({ patientId, current }: { patientId: string; current: string }) {
  const { data } = useGet<Patient & { screenings: ScreeningRow[] }>(`/patients/${patientId}`)
  const rows = data?.screenings.filter((x) => x.id !== current) ?? []
  return (
    <Card title="Previous screenings">
      {!rows.length ? <p className="text-muted">No previous screenings.</p> : (
        <ul className="space-y-3">{rows.map((r) => (
          <li key={r.id}><Link className="link" to={`/doctor/review/${r.id}`}>{r.code}</Link><div className="text-xs text-muted">{dateTime(r.created_at)}</div><StatusBadge status={r.status} label={r.status_label} /></li>))}</ul>
      )}
    </Card>
  )
}

function FollowUps({ screeningId }: { screeningId: string }) {
  const { data } = useGet<List<Task>>(`/follow-ups?screening_id=${screeningId}`)
  if (!data?.items.length) return null
  return (
    <Card title="ASHA follow-up">
      <ul className="space-y-3">{data.items.map((x) => (
        <li key={x.id}><div className="font-medium">{TASK_KIND[x.kind]}</div><div className="text-muted">{x.status === 'open' ? `Due ${shortDate(x.due_date)}` : x.status === 'completed' ? 'Completed' : 'Cancelled'}, {x.asha}</div>{x.last_action && <div className="text-xs text-muted">Last update: {x.last_action}</div>}</li>))}</ul>
    </Card>
  )
}

function ClosePanel({ s }: { s: Screening }) {
  const tasks = useGet<List<Task>>(`/follow-ups?screening_id=${s.id}&status=open`)
  const close = useAction(() => api.post(`/screenings/${s.id}/close`, { reason: s.status === 'follow_up' ? 'Follow-up complete' : 'No referral required' }), { success: 'Patient journey closed' })
  const [asking, setAsking] = useState(false)
  const waiting = !!tasks.data?.items.length
  return (
    <Card title="Close patient journey">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p>{waiting ? 'The ASHA follow-up is still open. You can close the journey after it is completed.' : 'Close when no further screening action is needed. The record stays available.'}</p>
        <Button variant="secondary" disabled={waiting || !tasks.data} busy={close.isPending} onClick={() => setAsking(true)}>Close journey</Button>
      </div>
      <Confirm open={asking} onClose={() => setAsking(false)} title="Close this patient's journey?" action="Close for good" busy={close.isPending} onConfirm={() => close.mutate()}>No more steps can be added to {s.code} afterwards. A new screening can still be started for this patient.</Confirm>
    </Card>
  )
}

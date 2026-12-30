import { zodResolver } from '@hookform/resolvers/zod'
import { Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useParams } from 'react-router-dom'
import { z } from 'zod'
import { StatusBadge } from '../../components/badges'
import { toast } from '../../components/toast'
import { Alert, Button, Card, Confirm, Disclosure, Field, Load, PageHeader } from '../../components/ui'
import { EcgPanel } from '../../features/ecg/EcgPanel'
import { ReferralCard } from '../../features/referrals/ReferralCard'
import { JourneyStrip, Timeline } from '../../features/screening/Journey'
import { PatientCard, ResultCard, ReviewsCard } from '../../features/screening/ScreeningFacts'
import { useAction, useGet } from '../../hooks'
import { api } from '../../services/api'
import type { Referral, Screening } from '../../types'
import { INTERPRETATION, today } from '../../utils/format'

export function ExaminationPage() {
  const { id } = useParams()
  const referral = useGet<Referral>(`/referrals/${id}`)
  return <Load query={referral}>{(r) => <Detail key={r.id} r={r} />}</Load>
}

function Detail({ r }: { r: Referral }) {
  const query = useGet<Screening>(`/screenings/${r.screening_id}`)
  const missed = useAction(() => api.post(`/appointments/${r.appointment!.id}/missed`), { success: 'Marked as missed. The ASHA worker has been told.', onSuccess: () => setAbsent(false) })
  const booked = r.appointment?.status === 'booked'
  const entering = booked && r.result?.status !== 'final'
  const [absent, setAbsent] = useState(false)
  const past = booked && new Date(r.appointment!.starts_at) <= new Date()
  const report = () => void api.download(`/referrals/${r.id}/result/report`, r.result!.report_name!).catch(toast.error)
  return (
    <Load query={query}>
      {(s) => (
        <>
          <PageHeader title={r.patient.name ?? 'Name not recorded'} note={<span className="flex flex-wrap items-center gap-x-4 gap-y-1"><span className="tabular-nums">{r.screening_code}</span><StatusBadge status={s.status} label={s.status_label} /></span>}>
            {past && <Button variant="secondary" onClick={() => setAbsent(true)}>Patient did not attend</Button>}
          </PageHeader>
          <Confirm open={absent} onClose={() => setAbsent(false)} title="Mark this appointment as missed?" action="Mark as missed" busy={missed.isPending} onConfirm={() => missed.mutate()}>The slot is used up, the ASHA worker is asked to contact the patient, and a new date has to be booked.</Confirm>
          <JourneyStrip stages={s.stages} statusLabel={s.status_label} />
          <div className="grid items-start gap-6 xl:grid-cols-2">
            <div className="min-w-0 space-y-6">
              <ReferralCard referral={r} screening={s} canBook={s.actions.includes('book') || s.actions.includes('reschedule')} />
              <PatientCard s={s} />
              <ReviewsCard s={s} />
              {!entering && <Timeline events={s.events} />}
            </div>
            <div className="min-w-0 space-y-6">
              {r.result?.status === 'final' && <ResultCard s={{ referral: r }} onReport={report} />}
              {entering ? <ResultForm r={r} /> : <EcgPanel ecgs={s.ecgs} />}
            </div>
          </div>
          {entering && <div className="mt-6 space-y-6"><Disclosure title="Screening ECG"><EcgPanel ecgs={s.ecgs} /></Disclosure><Timeline events={s.events} /></div>}
        </>
      )}
    </Load>
  )
}

const schema = z.object({
  exam_date: z.string().min(1, 'Enter the date').refine((v) => v <= today(), 'The date cannot be in the future'),
  ef_percent: z.string().refine((v) => v.trim() !== '' && +v >= 5 && +v <= 85, 'Enter a value from 5 to 85'),
  findings: z.string().trim().min(5, 'Describe the findings'),
  interpretation: z.enum(['low_ef', 'normal_ef', 'other_abnormality', 'inconclusive'], 'Choose your interpretation'),
  recommendations: z.string(),
  confirmed: z.boolean(),
})
type Values = z.infer<typeof schema>

function ResultForm({ r }: { r: Referral }) {
  const input = useRef<HTMLInputElement>(null)
  const { register, handleSubmit, setError, watch, formState: { errors } } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: {
    exam_date: r.result?.exam_date ?? today(), ef_percent: r.result ? String(r.result.ef_percent) : '', findings: r.result?.findings ?? '',
    interpretation: r.result?.interpretation as Values['interpretation'], recommendations: r.result?.recommendations ?? '', confirmed: false } })
  const put = ({ confirmed: _, ...v }: Values) => api.put(`/referrals/${r.id}/result`, { ...v, ef_percent: +v.ef_percent, recommendations: v.recommendations || null })
  const draft = useAction(put, { success: 'Draft saved' })
  const final = useAction(async (v: Values) => { await put(v); return api.post(`/referrals/${r.id}/result/finalise`) }, { success: `Result sent to ${r.from_facility}` })
  const upload = useAction((f: File) => api.upload(`/referrals/${r.id}/result/report`, f), { success: 'Report attached' })
  return (
    <Card title="Echo examination result" className="border-t-2! border-t-brand!">
      <form className="space-y-4" noValidate onSubmit={handleSubmit((v) => (v.confirmed ? final.mutate(v) : setError('confirmed', { message: 'Confirm that this is your interpretation' })))}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Examination date" required error={errors.exam_date?.message}><input type="date" className="control" max={today()} {...register('exam_date')} /></Field>
          <Field label="Measured EF (%)" required error={errors.ef_percent?.message} hint="From 5 to 85"><input className="control" type="number" step="0.5" min={5} max={85} inputMode="decimal" {...register('ef_percent')} /></Field>
        </div>
        <Field label="Clinical findings" required error={errors.findings?.message}><textarea className="control" rows={3} {...register('findings')} /></Field>
        <Field label="Your interpretation" required error={errors.interpretation?.message} hint="The application does not suggest a diagnosis from the EF value.">
          <select className="control" {...register('interpretation')}><option value="">Select</option>{Object.entries(INTERPRETATION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </Field>
        <Field label="Recommendations"><textarea className="control" rows={2} {...register('recommendations')} /></Field>
        <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4">
          <input ref={input} type="file" className="sr-only" aria-label="Echo report file" accept=".pdf,.png,.jpg,.jpeg" onChange={(e) => { const f = e.target.files?.[0]; if (f) upload.mutate(f); e.target.value = '' }} />
          <Button variant="secondary" icon={Upload} busy={upload.isPending} disabled={!r.result} onClick={() => input.current?.click()}>Attach report</Button>
          <span className="text-muted">{r.result?.report_name ?? (r.result ? 'Demonstration PDF, PNG or JPEG' : 'Save a draft first to attach a report')}</span>
        </div>
        <div className="border-t border-line pt-4"><label className="choice"><input type="checkbox" {...register('confirmed')} />I examined this patient and confirm this interpretation</label></div>
        {errors.confirmed && <p className="text-xs text-bad">{errors.confirmed.message}</p>}
        <Alert tone="neutral">A final result cannot be changed. It goes to the Medical Officer at {r.from_facility}.</Alert>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" busy={draft.isPending} onClick={handleSubmit((v) => draft.mutate(v))}>Save draft</Button>
          <Button type="submit" busy={final.isPending} disabled={!watch('confirmed')}>Finalise and send</Button>
        </div>
      </form>
    </Card>
  )
}

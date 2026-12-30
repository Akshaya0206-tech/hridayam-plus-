import clsx from 'clsx'
import { Check, Download, OctagonAlert, Send, Upload } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Button, Card, CheckList, Disclosure, Field, Load } from '../../components/ui'
import { useAction, useGet, useRules } from '../../hooks'
import { api } from '../../services/api'
import type { ClinicalRules, List, Screening } from '../../types'
import { EcgPanel } from '../ecg/EcgPanel'
import { AllowanceNote } from './Allowance'
import { PatientFacts } from './ScreeningFacts'

export const STEPS = ['Patient details and consent', 'Medical history', 'Symptoms and red flags', 'Screening eligibility', 'ECG recording', 'Review and submission']

/** Progress through the six steps: a labelled line on wide screens, a short count on phones. */
export function Stepper({ step }: { step: number }) {
  const { t } = useTranslation()
  return (
    <div className="mb-6">
      <div className="md:hidden">
        <p><span className="text-muted">{t('Step')} {step + 1} / {STEPS.length}</span> <span className="ml-1 font-medium">{t(STEPS[step])}</span></p>
        <div className="mt-2 flex gap-1" aria-hidden>{STEPS.map((name, i) => <span key={name} className={clsx('h-1 flex-1 rounded-sm', i <= step ? 'bg-brand' : 'bg-line')} />)}</div>
      </div>
      <ol className="flex max-md:hidden" aria-label="Screening steps">
        {STEPS.map((name, i) => (
          <li key={name} aria-current={i === step ? 'step' : undefined} className={clsx('flex-1 border-t-2 pt-2.5 pr-3', i < step ? 'border-brand' : i === step ? 'border-brand' : 'border-line')}>
            <span className={clsx('flex items-start gap-1.5 text-[0.8125rem]', i === step ? 'font-semibold text-brand' : i < step ? 'text-ink' : 'text-muted')}>
              {i < step ? <Check className="mt-0.5 size-3.5 shrink-0 text-brand" aria-label="Done" /> : <span className="tabular-nums">{i + 1}.</span>}{t(name)}
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}

/** Continues an open screening from wherever the server says it is. */
export function ScreeningWizard({ s }: { s: Screening }) {
  const rules = useRules()
  const [editing, setEditing] = useState(false)
  const open = ['draft', 'ineligible'].includes(s.status)
  const ready = !open || (s.symptoms && s.red_flags_checked_at && !editing)
  const step = open ? 3 : ['eligible', 'repeat_ecg'].includes(s.status) ? 4 : 5
  return (
    <Load query={rules}>
      {(r) => (
        <>
          {!ready ? <AssessmentSteps s={s} rules={r} onDone={() => setEditing(false)} /> : (
            <>
              <Stepper step={step} />
              {step === 3 && <EligibilityStep s={s} onBack={() => setEditing(true)} />}
              {step === 4 && <EcgStep s={s} />}
              {step === 5 && <SubmitStep s={s} />}
            </>
          )}
          <div className="mt-6"><Disclosure title="What has been recorded so far"><PatientFacts s={s} /></Disclosure></div>
        </>
      )}
    </Load>
  )
}

export interface AssessmentValue { conditions: string[]; history_notes: string; np_ncd_registered: boolean; symptoms: string[]; other_symptom: string; onset: string }
export const emptyAssessment: AssessmentValue = { conditions: [], history_notes: '', np_ncd_registered: false, symptoms: [], other_symptom: '', onset: '' }

export function HistoryFields({ rules, value, onChange }: { rules: ClinicalRules; value: AssessmentValue; onChange: (v: AssessmentValue) => void }) {
  return (
    <div className="space-y-4">
      <CheckList legend="Known conditions" options={rules.history} value={value.conditions} onChange={(conditions) => onChange({ ...value, conditions })} />
      <Field label="Other relevant history"><textarea className="control" rows={2} maxLength={2000} value={value.history_notes} onChange={(e) => onChange({ ...value, history_notes: e.target.value })} /></Field>
      <label className="choice"><input type="checkbox" checked={value.np_ncd_registered} onChange={(e) => onChange({ ...value, np_ncd_registered: e.target.checked })} />Already registered under NP-NCD</label>
    </div>
  )
}
export function SymptomFields({ rules, value, onChange }: { rules: ClinicalRules; value: AssessmentValue; onChange: (v: AssessmentValue) => void }) {
  return (
    <div className="space-y-4">
      <CheckList legend="Symptoms reported by the patient" options={rules.symptoms} value={value.symptoms} onChange={(symptoms) => onChange({ ...value, symptoms })} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Other relevant symptom"><input className="control" maxLength={2000} value={value.other_symptom} onChange={(e) => onChange({ ...value, other_symptom: e.target.value })} /></Field>
        <Field label="When did it start?"><input className="control" maxLength={60} placeholder="For example, 3 weeks ago" value={value.onset} onChange={(e) => onChange({ ...value, onset: e.target.value })} /></Field>
      </div>
      {!value.symptoms.length && !value.other_symptom && <p className="text-muted">Leave everything blank if the patient has no symptoms.</p>}
    </div>
  )
}
export const assessmentBody = (v: AssessmentValue) => ({ ...v, history_notes: v.history_notes || null, other_symptom: v.other_symptom.trim() || null, onset: v.onset || null })

function AssessmentSteps({ s, rules, onDone }: { s: Screening; rules: ClinicalRules; onDone: () => void }) {
  const { t } = useTranslation()
  const [part, setPart] = useState<1 | 2>(s.symptoms ? 2 : 1)
  const [value, setValue] = useState<AssessmentValue>(() => s.history && s.symptoms ? {
    conditions: s.history.conditions.map((c) => c.key), history_notes: s.history.notes ?? '', np_ncd_registered: s.history.np_ncd_registered,
    symptoms: s.symptoms.items.map((c) => c.key), other_symptom: s.symptoms.other ?? '', onset: s.symptoms.onset ?? '',
  } : emptyAssessment)
  const [flags, setFlags] = useState<string[]>([])
  const [none, setNone] = useState(false)
  const [notes, setNotes] = useState('')
  const put = () => api.put(`/screenings/${s.id}/assessment`, assessmentBody(value))
  const save = useAction(async () => { await put(); return api.post(`/screenings/${s.id}/red-flags`, { flags: [], notes: null }) }, { onSuccess: onDone })
  // The alert must go out even if saving the history fails. Symptoms left blank in an emergency are not stored as "none".
  const alert = useAction(async () => {
    const asked = value.symptoms.length > 0 || !!value.other_symptom.trim()
    const saved = asked && await put().then(() => true, () => false)
    const known = rules.history.filter((h) => value.conditions.includes(h.key)).map((h) => h.label)
    const note = [notes, !saved && known.length && `Known conditions: ${known.join(', ')}`].filter(Boolean).join('. ')
    return api.post(`/screenings/${s.id}/red-flags`, { flags, notes: note || null })
  })
  return (
    <>
      <Stepper step={part} />
      <Card title={t(STEPS[part])}>
        {part === 1 ? <HistoryFields rules={rules} value={value} onChange={setValue} /> : (
          <div className="space-y-6">
            <SymptomFields rules={rules} value={value} onChange={setValue} />
            <section className="space-y-3 rounded-md border border-l-4 border-line border-l-bad p-4" aria-label="Red flags">
              <h3 className="flex items-center gap-2 text-[0.9375rem] font-semibold text-bad"><OctagonAlert className="size-4" aria-hidden />{t('Emergency check')}</h3>
              <CheckList tone="bad" legend="Does the patient have any of these now?" options={rules.red_flags} value={flags} onChange={(v) => { setFlags(v); if (v.length) setNone(false) }} />
              <label className="choice"><input type="checkbox" checked={none} onChange={(e) => { setNone(e.target.checked); if (e.target.checked) setFlags([]) }} />None of these warning signs</label>
              {flags.length > 0 && (
                <Alert tone="bad" title="Stop routine screening. Get the Medical Officer now.">
                  <p>Do not leave the patient alone. Do not wait for an ECG or an Echo appointment.</p>
                  <div className="mt-2"><Field label="Note for the doctor"><input className="control" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field></div>
                </Alert>
              )}
              <p className="text-xs text-muted">Demonstration checklist. A clinician-approved list is required before real use.</p>
            </section>
          </div>
        )}
        <div className="mt-6 flex items-center justify-between gap-2">
          {part === 2 ? <Button variant="secondary" onClick={() => setPart(1)}>{t('Back')}</Button> : <span />}
          {part === 1 ? <Button onClick={() => setPart(2)}>{t('Continue')}</Button>
            : flags.length > 0 ? <Button variant="danger" size="lg" busy={alert.isPending} onClick={() => alert.mutate()}>Alert Medical Officer</Button>
              : <Button disabled={!none} busy={save.isPending} onClick={() => save.mutate()}>{t('Continue')}</Button>}
        </div>
        {part === 2 && !none && !flags.length && <p className="mt-2 text-right text-xs text-muted">Answer the emergency check to continue.</p>}
      </Card>
    </>
  )
}

function EligibilityStep({ s, onBack }: { s: Screening; onBack: () => void }) {
  const { t } = useTranslation()
  const assess = useAction(() => api.post(`/screenings/${s.id}/eligibility`))
  return (
    <Card title={t('Screening eligibility')}>
      <div className="space-y-4">
        {s.eligibility && !s.eligibility.eligible ? (
          <Alert tone="warn" title="Not eligible for AI screening today">{s.eligibility.reason}</Alert>
        ) : <p>The rules check symptoms first, then risk factors. Patients with symptoms are always eligible.</p>}
        <AllowanceNote screeningId={s.id} />
        <div className="flex justify-between gap-2"><Button variant="secondary" onClick={onBack}>{t('Back')}</Button><Button busy={assess.isPending} onClick={() => assess.mutate()}>{s.eligibility ? 'Check again' : 'Check eligibility'}</Button></div>
      </div>
    </Card>
  )
}

function EcgSource({ s }: { s: Screening }) {
  const fixtures = useGet<List<{ key: string; label: string; file: string }>>('/ecg/fixtures')
  const [key, setKey] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const upload = useAction((file: File) => api.upload(`/screenings/${s.id}/ecg`, file), { quiet: true })
  const demo = useAction(() => api.post(`/screenings/${s.id}/ecg/demo`, { key }), { quiet: true })
  const error = upload.error ?? demo.error
  const chosen = fixtures.data?.items.find((f) => f.key === key)
  return (
    <div className="space-y-4">
      {error && <Alert tone="bad" title="ECG not accepted">{error.message}</Alert>}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-md border border-line p-4">
          <h3 className="font-medium">Upload digital ECG</h3>
          <p className="mt-1 mb-3 text-muted">12 leads, CSV or JSON, 8 to 60 seconds. Photos and PDFs cannot be read.</p>
          <input ref={input} type="file" accept=".csv,.json" className="sr-only" aria-label="ECG file" onChange={(e) => { const f = e.target.files?.[0]; if (f) { demo.reset(); upload.mutate(f) } e.target.value = '' }} />
          <Button variant="secondary" icon={Upload} busy={upload.isPending} onClick={() => input.current?.click()}>Choose file</Button>
        </div>
        {!!fixtures.data?.items.length && (
          <div className="rounded-md border border-line p-4">
            <h3 className="mb-3 font-medium">Use a demonstration ECG</h3>
            <select className="control" aria-label="Demonstration ECG" value={key} onChange={(e) => setKey(e.target.value)}>
              <option value="">Select a synthetic ECG</option>
              {fixtures.data.items.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
            </select>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button disabled={!key} busy={demo.isPending} onClick={() => { upload.reset(); demo.mutate() }}>Use this ECG</Button>
              {chosen && <Button variant="ghost" icon={Download} onClick={() => void api.download(`/ecg/fixtures/${chosen.key}/file`, chosen.file)}>Download file</Button>}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function EcgStep({ s }: { s: Screening }) {
  const { t } = useTranslation()
  const request = s.status === 'repeat_ecg' ? s.reviews.at(-1) : null
  return (
    <Card title={t('ECG recording')}>
      {request && <Alert tone="warn" title="The Medical Officer asked for a repeat ECG" className="mb-4">{request.notes ?? 'Record a new 12-lead ECG.'}</Alert>}
      {s.eligibility?.eligible && !request && <Alert tone="good" title="Eligible for screening" className="mb-4">{s.eligibility.reason}</Alert>}
      <EcgSource s={s} />
    </Card>
  )
}

function SubmitStep({ s }: { s: Screening }) {
  const [replace, setReplace] = useState(false)
  const doctors = useGet<List<{ id: string; name: string; waiting: number }>>(`/screenings/${s.id}/doctors`, { refetchInterval: 20_000 })
  const [picked, setPicked] = useState('')
  const listed = doctors.data?.items ?? []
  // Preselect only when there is nothing to decide: one doctor, or a repeat ECG going back to the same doctor.
  const doctor = listed.find((d) => d.id === picked) ?? listed.find((d) => d.id === s.assigned_doctor?.id) ?? (listed.length === 1 ? listed[0] : undefined)
  const submit = useAction(() => api.post(`/screenings/${s.id}/submit`, { doctor_id: doctor!.id }), { success: `Sent to ${doctor?.name}` })
  const unreadable = s.ecgs.at(-1)?.ai?.outcome === 'cannot_read'
  return (
    <div className="space-y-4">
      <EcgPanel ecgs={s.ecgs} />
      {replace && <Card title="Record again"><EcgSource s={s} /></Card>}
      <Card title="Choose a doctor">
        <Load query={doctors}>
          {(d) => d.items.length ? (
            <fieldset className="mb-4">
              <legend className="mb-2 text-muted">Doctors at {s.facility}. Only the doctor you choose is notified.</legend>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {d.items.map((x) => (
                  <label key={x.id} className="choice">
                    <input type="radio" name="doctor" checked={doctor?.id === x.id} onChange={() => setPicked(x.id)} />
                    <span>{x.name}<span className="block text-xs text-muted">{x.waiting ? `${x.waiting} waiting for review` : 'No one waiting'}</span></span>
                  </label>
                ))}
              </div>
            </fieldset>
          ) : <Alert tone="warn" title={`No doctor is available at ${s.facility}`} className="mb-4">This screening cannot be sent yet. Ask the Programme Officer to add a doctor, and contact a doctor directly if the patient needs care now.</Alert>}
        </Load>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p>{unreadable ? 'The signal cannot be read. Record it again if possible, or send it for the doctor to decide.' : 'Check the recording, then send it for review. Only the doctor can approve a referral.'}</p>
          <div className="flex gap-2">
            {!replace && <Button variant={unreadable ? 'primary' : 'secondary'} onClick={() => setReplace(true)}>Record again</Button>}
            <Button variant={unreadable ? 'secondary' : 'primary'} icon={Send} disabled={!doctor} busy={submit.isPending} onClick={() => submit.mutate()}>Send to doctor</Button>
          </div>
        </div>
      </Card>
    </div>
  )
}

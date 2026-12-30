import { zodResolver } from '@hookform/resolvers/zod'
import { useState, type FormEvent } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { z } from 'zod'
import { toast } from '../../components/toast'
import { Alert, Button, Card, CheckList, Field, Load, PageHeader } from '../../components/ui'
import { emptyAssessment, assessmentBody, HistoryFields, Stepper, SymptomFields } from '../../features/screening/Wizard'
import { useAction, useGet, useOnline, useRules, useSession } from '../../hooks'
import { api } from '../../services/api'
import { enqueue } from '../../services/sync'
import type { ClinicalRules, List, Patient, Screening } from '../../types'
import { IdentityFields, identityBody, identitySchema, type IdentityValues } from './identity'

const visitSchema = z.object({
  age: z.string().regex(/^\d{1,3}$/, 'Enter the age in years').refine((v) => +v <= 120, 'Check the age'),
  gender: z.enum(['female', 'male', 'other'], 'Select the gender'),
  method: z.enum(['verbal', 'written', 'thumbprint']),
  facility_id: z.string().min(1, 'Choose the PHC'),
  consent: z.boolean().refine(Boolean, 'Consent is needed before any screening data is saved'),
})
type VisitValues = z.infer<typeof visitSchema>

export function NewScreening() {
  const { t } = useTranslation()
  const online = useOnline()
  const [params] = useSearchParams()
  const patientId = params.get('patient')
  const patient = useGet<Patient>(`/patients/${patientId}`, { enabled: !!patientId && online })
  return (
    <>
      <PageHeader title={t('New Screening')} />
      {!online ? <OfflineDraft /> : patientId ? <Load query={patient}>{(p) => <Start key={p.id} patient={p} />}</Load> : <Start />}
    </>
  )
}

function useVisitForm(patient?: Patient) {
  const { user } = useSession()!
  return useForm<VisitValues>({ resolver: zodResolver(visitSchema), defaultValues: { age: patient ? String(patient.age) : '', gender: patient?.gender as VisitValues['gender'], method: 'verbal', facility_id: user.facilities[0]?.id ?? '', consent: false } })
}

function VisitFields({ form, minimumAge, lockGender }: { form: ReturnType<typeof useVisitForm>; minimumAge: number; lockGender?: boolean }) {
  const { t } = useTranslation()
  const { user } = useSession()!
  const online = useOnline()
  const own = user.facilities[0]
  const others = (useGet<List<{ id: string; name: string; district: string }>>('/screenings/phcs', { enabled: online }).data?.items ?? []).filter((p) => p.id !== own?.id)
  const { register, watch, formState: { errors } } = form
  const age = watch('age')
  const tooYoung = /^\d+$/.test(age) && +age < minimumAge
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={t('Age')} required error={errors.age?.message}><input className="control" inputMode="numeric" autoComplete="off" {...register('age')} /></Field>
        <Field label={t('Gender')} required error={errors.gender?.message}>
          <select className="control" {...register('gender')} aria-disabled={lockGender} tabIndex={lockGender ? -1 : undefined} style={lockGender ? { pointerEvents: 'none', background: 'var(--color-subtle)' } : undefined}>
            <option value="">Select</option><option value="female">{t('Female')}</option><option value="male">{t('Male')}</option><option value="other">{t('Other')}</option>
          </select>
        </Field>
        <Field label="PHC" required error={errors.facility_id?.message} hint={online ? 'Where the patient is being seen' : 'Other PHCs can be chosen when you are online'}>
          <select className="control" {...register('facility_id')}>
            {own && <option value={own.id}>{own.name} (yours)</option>}
            {[...new Set(others.map((p) => p.district))].sort().map((district) => (
              <optgroup key={district} label={district}>{others.filter((p) => p.district === district).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</optgroup>
            ))}
          </select>
        </Field>
      </div>
      {tooYoung && <Alert tone="warn" title={`Patients under ${minimumAge} are not part of AI screening`}>Continue normal clinical care with the Medical Officer.</Alert>}
      <div className="rounded-md border border-line p-4">
        <h3 className="font-medium">Consent</h3>
        <p className="mt-1 text-muted">Tell the patient: this is a demonstration screening. A computer tool looks at the ECG and a doctor makes every decision. The patient can say no or stop at any time, and normal care continues.</p>
        <div className="mt-3 grid items-end gap-4 sm:grid-cols-3">
          <Field label="How was consent given?"><select className="control" {...register('method')}><option value="verbal">Verbal</option><option value="written">Written</option><option value="thumbprint">Thumbprint</option></select></Field>
          <label className="choice sm:col-span-2"><input type="checkbox" {...register('consent')} />The patient understands and agrees</label>
        </div>
        {errors.consent && <p className="mt-2 text-xs text-bad">{errors.consent.message}</p>}
      </div>
    </div>
  )
}
const canStart = (age: string, minimum: number) => !/^\d+$/.test(age) || +age >= minimum

function Start({ patient }: { patient?: Patient }) {
  const { t } = useTranslation()
  const go = useNavigate()
  const rules = useRules()
  const visit = useVisitForm(patient)
  const identity = useForm<IdentityValues>({ resolver: zodResolver(identitySchema), defaultValues: { full_name: '', phone: '', village: '', preferred_language: 'ta', np_ncd_id: '' } })
  const [ref] = useState(() => crypto.randomUUID()) // makes a double click harmless
  const create = useAction((v: VisitValues) => api.post<Screening>('/screenings', {
    age: +v.age, gender: v.gender, facility_id: v.facility_id, consent: { given: v.consent, method: v.method }, client_ref: ref,
    ...(patient ? { patient_id: patient.id } : { identity: identityBody(identity.getValues()) }),
  }), { onSuccess: (s) => go(`/nurse/screenings/${s.id}`, { replace: true }) })

  async function submit(e: FormEvent) {
    e.preventDefault()
    const identityOk = patient ? true : await identity.trigger()
    await visit.handleSubmit((v) => { if (identityOk) create.mutate(v) })()
  }
  return (
    <Load query={rules}>
      {(r) => (
        <>
          <Stepper step={0} />
          <Card title={t('Patient details and consent')}>
            <form className="space-y-5" noValidate onSubmit={(e) => void submit(e)}>
              {patient ? <Alert tone="info" title={`${patient.name ?? 'Name not recorded'}, ${patient.code}`}>Existing patient. Previous screenings stay linked.</Alert> : <IdentityFields form={identity} />}
              <VisitFields form={visit} minimumAge={r.minimum_age} lockGender={!!patient} />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-muted">The screening ID is created when you continue. Use synthetic details only.</span>
                <Button type="submit" busy={create.isPending} disabled={!canStart(visit.watch('age'), r.minimum_age)}>{t('Continue')}</Button>
              </div>
            </form>
          </Card>
        </>
      )}
    </Load>
  )
}

/** Captures the first steps without a connection. No name or phone number is stored on the device. */
function OfflineDraft() {
  const rules = useRules()
  return <Load query={rules}>{(r) => <OfflineForm rules={r} />}</Load>
}
function OfflineForm({ rules }: { rules: ClinicalRules }) {
  const visit = useVisitForm()
  const [value, setValue] = useState(emptyAssessment)
  const [flags, setFlags] = useState<string[]>([])
  async function save(v: VisitValues) {
    await enqueue('screening_draft', `Screening draft: ${v.gender}, ${v.age} years`, {
      screening: { age: +v.age, gender: v.gender, facility_id: v.facility_id, consent: { given: v.consent, method: v.method } }, assessment: assessmentBody(value),
    })
    toast.success('Draft saved on this device. It will be sent when you are online.')
    visit.reset()
    setValue(emptyAssessment)
  }
  return (
    <form className="space-y-4" noValidate onSubmit={visit.handleSubmit(save)}>
      <Alert tone="warn" title="You are offline. This saves a draft only.">Do not enter the patient's name or phone number. Add them after synchronising. The ECG and doctor review need a connection.</Alert>
      <Card title="Emergency check">
        <CheckList tone="bad" legend="Does the patient have any of these now?" options={rules.red_flags} value={flags} onChange={setFlags} />
        {flags.length > 0 && <Alert tone="bad" title="Stop. Get the Medical Officer now." className="mt-3">You are offline, so no alert can be sent. Call or go to the doctor yourself.</Alert>}
      </Card>
      {!flags.length && (
        <>
          <Card title="Patient details and consent"><VisitFields form={visit} minimumAge={rules.minimum_age} /></Card>
          <Card title="Medical history"><HistoryFields rules={rules} value={value} onChange={setValue} /></Card>
          <Card title="Symptoms"><SymptomFields rules={rules} value={value} onChange={setValue} /></Card>
          <div className="flex justify-end"><Button type="submit" size="lg" disabled={!canStart(visit.watch('age'), rules.minimum_age)}>Save offline draft</Button></div>
        </>
      )}
    </form>
  )
}

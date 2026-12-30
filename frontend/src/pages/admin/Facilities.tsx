import { zodResolver } from '@hookform/resolvers/zod'
import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { Badge, Button, Card, Dialog, Field, Load, Menu, PageHeader, Table } from '../../components/ui'
import { useAction, useGet } from '../../hooks'
import { api } from '../../services/api'
import type { District, Facility, List } from '../../types'
import { AiSwitch } from './AiSwitch'

const TYPE = { PHC: 'Primary Health Centre', CHC: 'Community Health Centre', DH: 'District hospital' }

export function Districts() {
  const { t } = useTranslation()
  const list = useGet<List<District>>('/districts')
  const facilities = useGet<List<Facility>>('/facilities')
  return (
    <>
      <PageHeader title={t('District Management')} />
      <Load query={list}>{(d) => (
        <div className="space-y-4">{d.items.map((x) => (
          <Card key={x.id} title={x.name} action={<span className="text-muted">{x.phcs} PHCs, {x.chcs} CHCs, {x.hospitals} hospitals</span>} flush>
            <Table rows={(facilities.data?.items ?? []).filter((f) => f.district_id === x.id)} rowKey={(f) => f.id} columns={[
              { head: 'Facility', cell: (f) => f.name }, { head: 'Type', cell: (f) => TYPE[f.type] }, { head: 'Echo service', cell: (f) => (f.type === 'PHC' ? f.echo_links[0]?.name ?? 'Not linked' : f.echo ? `${f.echo.daily_slots} slots a day` : 'None') },
              { head: 'Status', cell: (f) => <Badge tone={f.is_active ? 'good' : 'neutral'}>{f.is_active ? 'Active' : 'Inactive'}</Badge> },
            ]} />
          </Card>))}</div>)}</Load>
    </>
  )
}

export function Phcs() {
  const { t } = useTranslation()
  const list = useGet<List<Facility>>('/facilities?type=PHC')
  const [edit, setEdit] = useState<Facility | 'new' | null>(null)
  const [links, setLinks] = useState<Facility | null>(null)
  const [ai, setAi] = useState<Facility | null>(null)
  return (
    <>
      <PageHeader title={t('PHC Management')}><Button icon={Plus} onClick={() => setEdit('new')}>Register PHC</Button></PageHeader>
      <Card flush><Load query={list}>{(d) => <Table rows={d.items} rowKey={(f) => f.id} columns={[
        { head: 'PHC', cell: (f) => <>{f.name}<div className="text-xs text-muted">{f.code}, {f.district}</div></> },
        { head: 'Hours', cell: (f) => `${f.opens_at} to ${f.closes_at}` },
        { head: 'ECG', cell: (f) => <>{f.ecg_device ?? 'Not recorded'}{!f.ecg_working && <div><Badge tone="bad">Not working</Badge></div>}</> },
        { head: 'Linked Echo facilities', cell: (f) => f.echo_links.map((l) => l.name).join(', ') || <Badge tone="warn">None linked</Badge> },
        { head: 'AI screening', cell: (f) => <Badge tone={f.ai_enabled ? 'good' : 'warn'}>{f.ai_enabled ? 'On' : 'Paused'}</Badge> },
        { head: 'Status', cell: (f) => <Badge tone={f.is_active ? 'good' : 'neutral'}>{f.is_active ? 'Active' : 'Inactive'}</Badge> },
        { head: '', align: 'right', cell: (f) => <span className="inline-flex items-center gap-1"><Button size="sm" variant="secondary" onClick={() => setEdit(f)}>Edit</Button><Menu label={`More actions for ${f.name}`} items={[{ label: 'Echo links', onSelect: () => setLinks(f) }, { label: f.ai_enabled ? 'Pause AI' : 'Resume AI', onSelect: () => setAi(f), danger: f.ai_enabled }]} /></span> },
      ]} />}</Load></Card>
      {edit && <FacilityDialog facility={edit === 'new' ? undefined : edit} types={['PHC']} onClose={() => setEdit(null)} />}
      {links && <LinksDialog facility={links} onClose={() => setLinks(null)} />}
      {ai && <AiSwitch site={ai} onClose={() => setAi(null)} />}
    </>
  )
}

export function EchoFacilities() {
  const { t } = useTranslation()
  const list = useGet<List<Facility>>('/facilities?type=CHC&type=DH')
  const [edit, setEdit] = useState<Facility | 'new' | null>(null)
  const [service, setService] = useState<Facility | null>(null)
  return (
    <>
      <PageHeader title={t('Echo Facilities')}><Button icon={Plus} onClick={() => setEdit('new')}>Register CHC or hospital</Button></PageHeader>
      <Card flush><Load query={list}>{(d) => <Table rows={d.items} rowKey={(f) => f.id} columns={[
        { head: 'Facility', cell: (f) => <>{f.name}<div className="text-xs text-muted">{TYPE[f.type]}, {f.district}</div></> },
        { head: 'Hours', cell: (f) => `${f.opens_at} to ${f.closes_at}` },
        { head: 'Echo slots', cell: (f) => (f.echo ? `${f.echo.daily_slots} a day, ${f.echo.slot_minutes} min` : 'No Echo service') },
        { head: 'Equipment', cell: (f) => f.echo && <Badge tone={f.echo.equipment_status === 'working' ? 'good' : 'bad'}>{f.echo.equipment_status === 'working' ? 'Working' : 'Maintenance'}</Badge> },
        { head: '', align: 'right', cell: (f) => <span className="inline-flex gap-1"><Button size="sm" variant="secondary" onClick={() => setEdit(f)}>Edit</Button><Button size="sm" variant="secondary" onClick={() => setService(f)}>{f.echo ? 'Echo service' : 'Add Echo service'}</Button></span> },
      ]} />}</Load></Card>
      {edit && <FacilityDialog facility={edit === 'new' ? undefined : edit} types={['CHC', 'DH']} onClose={() => setEdit(null)} />}
      {service && <EchoServiceDialog facility={service} onClose={() => setService(null)} />}
    </>
  )
}

const schema = z.object({
  name: z.string().trim().min(2, 'Enter a name').max(120), code: z.string().trim().regex(/^[A-Za-z0-9-]{3,20}$/, 'Use 3 to 20 letters, numbers or hyphens'), type: z.enum(['PHC', 'CHC', 'DH']), district_id: z.string().min(1, 'Select a district'),
  address: z.string(), opens_at: z.string().min(1, 'Required'), closes_at: z.string().min(1, 'Required'), ecg_device: z.string().max(80), equipment_notes: z.string(), is_active: z.boolean(), ecg_working: z.boolean(),
}).refine((v) => v.opens_at < v.closes_at, { path: ['closes_at'], message: 'Must be after opening time' })
type Values = z.infer<typeof schema>

function FacilityDialog({ facility: f, types, onClose }: { facility?: Facility; types: Values['type'][]; onClose: () => void }) {
  const districts = useGet<List<District>>('/districts')
  const { register, handleSubmit, formState: { errors } } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: {
    name: f?.name ?? '', code: f?.code ?? '', type: f?.type ?? types[0], district_id: f?.district_id ?? '', address: f?.address ?? '', opens_at: f?.opens_at ?? '09:00', closes_at: f?.closes_at ?? '16:00',
    ecg_device: f?.ecg_device ?? '', equipment_notes: f?.equipment_notes ?? '', is_active: f?.is_active ?? true, ecg_working: f?.ecg_working ?? true } })
  const save = useAction(({ code, type, district_id, is_active, ecg_working, equipment_notes, ...v }: Values) => {
    const common = { ...v, address: v.address || null, ecg_device: v.ecg_device || null }
    return f ? api.patch(`/facilities/${f.id}`, { ...common, is_active, ecg_working, equipment_notes: equipment_notes || null }) : api.post('/facilities', { ...common, code, type, district_id })
  }, { success: f ? 'Facility updated' : 'Facility registered', onSuccess: onClose })
  return (
    <Dialog open onClose={onClose} title={f ? `Edit ${f.name}` : 'Register facility'} wide>
      {districts.data ? (
        <form className="space-y-4" noValidate onSubmit={handleSubmit((v) => save.mutate(v))}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" required error={errors.name?.message}><input className="control" {...register('name')} /></Field>
            <Field label="Facility code" required error={errors.code?.message}><input className="control" disabled={!!f} {...register('code')} /></Field>
            <Field label="Type"><select className="control" disabled={!!f} {...register('type')}>{types.map((x) => <option key={x} value={x}>{TYPE[x]}</option>)}</select></Field>
            <Field label="District" required error={errors.district_id?.message}><select className="control" disabled={!!f} {...register('district_id')}><option value="">Select</option>{districts.data.items.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></Field>
            <Field label="Opens" error={errors.opens_at?.message}><input type="time" className="control" {...register('opens_at')} /></Field>
            <Field label="Closes" error={errors.closes_at?.message}><input type="time" className="control" {...register('closes_at')} /></Field>
            <Field label="Address"><input className="control" {...register('address')} /></Field>
            {types.includes('PHC') && <Field label="ECG device"><input className="control" {...register('ecg_device')} /></Field>}
          </div>
          {f && <Field label="Equipment notes"><textarea className="control" rows={2} {...register('equipment_notes')} /></Field>}
          {f && <div className="grid gap-2 sm:grid-cols-2"><label className="choice"><input type="checkbox" {...register('is_active')} />Facility is active</label>{f.type === 'PHC' && <label className="choice"><input type="checkbox" {...register('ecg_working')} />ECG machine is working</label>}</div>}
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" busy={save.isPending}>Save</Button></div>
        </form>
      ) : null}
    </Dialog>
  )
}

function LinksDialog({ facility, onClose }: { facility: Facility; onClose: () => void }) {
  const hospitals = useGet<List<Facility>>('/facilities?type=CHC&type=DH')
  const [first, setFirst] = useState(facility.echo_links[0]?.echo_facility_id ?? '')
  const [second, setSecond] = useState(facility.echo_links[1]?.echo_facility_id ?? '')
  const save = useAction(() => api.put(`/facilities/${facility.id}/echo-links`, { echo_facility_ids: [first, second].filter(Boolean) }), { success: 'Echo links updated', onSuccess: onClose })
  const options = (hospitals.data?.items ?? []).filter((h) => h.echo)
  const select = (value: string, set: (v: string) => void, not: string) => <select className="control" value={value} onChange={(e) => set(e.target.value)}><option value="">None</option>{options.filter((o) => o.echo!.id !== not).map((o) => <option key={o.id} value={o.echo!.id}>{o.name} ({o.district})</option>)}</select>
  return (
    <Dialog open onClose={onClose} title={`Echo links for ${facility.name}`}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
        <Field label="First choice" hint="Used to calculate the high-risk screening allowance">{select(first, setFirst, second)}</Field>
        <Field label="Second choice">{select(second, setSecond, first)}</Field>
        <div className="flex justify-end"><Button type="submit" busy={save.isPending} disabled={!first}>Save</Button></div>
      </form>
    </Dialog>
  )
}

function EchoServiceDialog({ facility, onClose }: { facility: Facility; onClose: () => void }) {
  const [slots, setSlots] = useState(String(facility.echo?.daily_slots ?? 8))
  const [minutes, setMinutes] = useState(String(facility.echo?.slot_minutes ?? 30))
  const [status, setStatus] = useState(facility.echo?.equipment_status ?? 'working')
  const save = useAction(() => api.put(`/facilities/${facility.id}/echo-service`, { daily_slots: +slots, slot_minutes: +minutes, equipment_status: status }), { success: 'Echo service updated', onSuccess: onClose })
  const valid = /^\d+$/.test(slots) && +slots <= 60
  return (
    <Dialog open onClose={onClose} title={`Echo service at ${facility.name}`}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
        <Field label="Slots per day" error={valid ? undefined : 'Enter 0 to 60'} hint="Limited by working hours. Changes apply from tomorrow. Booked patients keep their time."><input className="control" inputMode="numeric" value={slots} onChange={(e) => setSlots(e.target.value)} /></Field>
        <Field label="Minutes per slot"><select className="control" value={minutes} onChange={(e) => setMinutes(e.target.value)}>{[15, 20, 30, 45, 60].map((m) => <option key={m}>{m}</option>)}</select></Field>
        <Field label="Equipment"><select className="control" value={status} onChange={(e) => setStatus(e.target.value)}><option value="working">Working</option><option value="maintenance">Under maintenance (stops new bookings)</option></select></Field>
        <div className="flex justify-end"><Button type="submit" busy={save.isPending} disabled={!valid}>Save</Button></div>
      </form>
    </Dialog>
  )
}

import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Badge, Button, Card, Dialog, Field, Load, Metrics, PageHeader, Stat, Table, Tabs } from '../../components/ui'
import { CapacityFacts, Meter } from '../../features/capacity/CapacityFacts'
import { Simulator } from '../../features/capacity/Simulator'
import { useAction, useGet } from '../../hooks'
import { api } from '../../services/api'
import type { CapacityRow } from '../../types'
import { date, percent } from '../../utils/format'

interface Policy { max_additional_per_phc: number; symptomatic_per_phc: number; expected_flag_rate: number; audit_reserve: number; horizon_days: number; warning_utilisation: number }
interface Data {
  facilities: CapacityRow[]; districts: { district_id: string; district: string; linked_phcs: number; total_slots: number; booked_slots: number; remaining_slots: number; backlog: number; shortage: number; committed_utilisation: number }[]
  policy: Policy; overrides: (Policy & { echo_facility_id: string; name: string })[]; snapshots: { date: string; name: string; utilisation: number; booked: number; total: number; allowance: number }[]
}

export function CapacityPage() {
  const { t } = useTranslation()
  const [view, setView] = useState<'live' | 'rules' | 'simulator'>('live')
  const query = useGet<Data>('/capacity', { refetchInterval: 30_000 })
  const [open, setOpen] = useState<CapacityRow | null>(null)
  return (
    <>
      <PageHeader title={t('Capacity Management')} note="Appointments and slots recorded in this prototype. The planning simulator is a projection." />
      <Tabs value={view} onChange={setView} options={[['live', 'Current capacity'], ['rules', 'Capacity rules'], ['simulator', 'Planning simulator']]} />
      {view === 'simulator' ? <Simulator /> : (
        <Load query={query}>
          {(d) => view === 'rules' ? <Rules data={d} /> : (
            <div className="space-y-4">
              <Metrics>
                <Stat label="Echo slots ahead" value={d.facilities.reduce((n, f) => n + f.total_slots, 0)} note={`Next ${d.policy.horizon_days} days`} />
                <Stat label="Free slots" value={d.facilities.reduce((n, f) => n + f.remaining_slots, 0)} />
                <Stat label="Waiting for booking" value={d.facilities.reduce((n, f) => n + f.backlog, 0)} />
                <Stat label="Facilities with warnings" value={d.facilities.filter((f) => f.warnings.length).length} tone={d.facilities.some((f) => f.warnings.length) ? 'warn' : undefined} />
              </Metrics>
              <Card title="Echo facilities" flush><Table rows={d.facilities} rowKey={(f) => f.echo_facility_id} columns={[
                { head: 'Facility', cell: (f) => <>{f.name}<div className="text-xs text-muted">{f.district}, {f.linked_phcs} PHCs</div></> }, { head: 'Expected use', cell: (f) => <div className="min-w-36"><Meter value={f.committed_utilisation} label="of slots" /></div> },
                { head: 'Free', align: 'right', cell: (f) => `${f.remaining_slots} of ${f.total_slots}`, sort: (f) => f.remaining_slots }, { head: 'Backlog', align: 'right', cell: (f) => f.backlog, sort: (f) => f.backlog }, { head: 'Extra screenings per PHC', align: 'right', cell: (f) => `${f.allowance_per_phc} of ${f.max_additional_per_phc}` },
                { head: 'Status', cell: (f) => <Badge tone={f.warnings.length ? 'warn' : 'good'}>{f.warnings.length ? 'Attention' : 'Enough capacity'}</Badge> }, { head: '', align: 'right', cell: (f) => <Button size="sm" variant="secondary" onClick={() => setOpen(f)}>Details</Button> },
              ]} /></Card>
              <Card title="Districts" flush><Table rows={d.districts} rowKey={(x) => x.district_id} columns={[
                { head: 'District', cell: (x) => x.district }, { head: 'Slots', align: 'right', cell: (x) => x.total_slots, sort: (x) => x.total_slots }, { head: 'Booked', align: 'right', cell: (x) => x.booked_slots }, { head: 'Free', align: 'right', cell: (x) => x.remaining_slots, sort: (x) => x.remaining_slots },
                { head: 'Backlog', align: 'right', cell: (x) => x.backlog }, { head: 'Expected use', align: 'right', cell: (x) => percent(x.committed_utilisation), sort: (x) => x.committed_utilisation }, { head: 'Expected shortage', align: 'right', cell: (x) => x.shortage || 'None' },
              ]} /></Card>
              <Card title="Capacity record" flush><Table rows={d.snapshots.slice(0, 12)} rowKey={(s) => `${s.date}${s.name}`} columns={[
                { head: 'Date', cell: (s) => date(s.date) }, { head: 'Facility', cell: (s) => s.name }, { head: 'Booked', align: 'right', cell: (s) => `${s.booked} of ${s.total}` }, { head: 'Expected use', align: 'right', cell: (s) => percent(s.utilisation) }, { head: 'Extra screenings per PHC', align: 'right', cell: (s) => s.allowance },
              ]} /></Card>
            </div>
          )}
        </Load>
      )}
      <Dialog open={!!open} onClose={() => setOpen(null)} title={open?.name ?? ''} wide>{open && <CapacityFacts c={open} />}</Dialog>
    </>
  )
}

const FIELDS: [keyof Policy, string, string, number, number, boolean][] = [
  ['max_additional_per_phc', 'Maximum extra high-risk screenings per PHC per day', 'Upper limit when capacity is free', 0, 20, false], ['symptomatic_per_phc', 'Expected symptomatic screenings per PHC per day', 'Capacity is kept for these first', 1, 100, false],
  ['expected_flag_rate', 'Expected share referred for Echo (%)', 'Planning assumption. This does not change the AI threshold.', 1, 100, true], ['audit_reserve', 'Slots reserved for quality audits (%)', 'Kept out of the allowance', 0, 50, true],
  ['horizon_days', 'Days to look ahead', '7 to 30', 7, 30, false], ['warning_utilisation', 'Warn when expected use reaches (%)', 'Sends a notification', 1, 100, true],
]

function Rules({ data }: { data: Data }) {
  const [target, setTarget] = useState('')
  const saved = data.overrides.find((o) => o.echo_facility_id === target)
  const remove = useAction(() => api.delete(`/capacity/policy/${target}`), { success: 'Facility rules removed. Programme defaults apply.' })
  return (
    <div className="space-y-4">
      <Alert tone="info" title="What these rules can and cannot do">They only limit extra screening of people without symptoms. They never block a symptomatic patient, reject a referral or change the AI threshold.</Alert>
      <Card title="Capacity rules" action={saved && <Button size="sm" variant="ghost" busy={remove.isPending} onClick={() => remove.mutate()}>Use programme defaults</Button>}>
        <div className="mb-5 max-w-md"><Field label="Apply to" hint={target ? (saved ? 'This facility has its own rules.' : 'This facility uses the programme defaults. Saving creates its own rules.') : undefined}>
          <select className="control" value={target} onChange={(e) => setTarget(e.target.value)}><option value="">Programme defaults</option>{data.facilities.map((f) => <option key={f.echo_facility_id} value={f.echo_facility_id}>{f.name}</option>)}</select></Field></div>
        <PolicyForm key={`${target}${!!saved}`} policy={saved ?? data.policy} target={target} />
      </Card>
    </div>
  )
}

function PolicyForm({ policy, target }: { policy: Policy; target: string }) {
  const [values, setValues] = useState(() => Object.fromEntries(FIELDS.map(([k, , , , , pct]) => [k, String(pct ? +(policy[k] * 100).toFixed(1) : policy[k])])) as Record<keyof Policy, string>)
  const wrong = (k: keyof Policy, min: number, max: number, pct: boolean) => values[k].trim() === '' || !(+values[k] >= min && +values[k] <= max) || (!pct && !Number.isInteger(+values[k]))
  const save = useAction(() => api.put(`/capacity/policy${target ? `?echo_facility_id=${target}` : ''}`, Object.fromEntries(FIELDS.map(([k, , , , , pct]) => [k, pct ? +values[k] / 100 : +values[k]]))), { success: 'Capacity rules saved' })
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
      <div className="grid gap-4 md:grid-cols-2">
        {FIELDS.map(([k, label, hint, min, max, pct]) => <Field key={k} label={label} hint={hint} error={wrong(k, min, max, pct) ? `Enter ${min} to ${max}` : undefined}><input className="control" inputMode="decimal" value={values[k]} onChange={(e) => setValues({ ...values, [k]: e.target.value })} /></Field>)}
      </div>
      <div className="flex justify-end"><Button type="submit" busy={save.isPending} disabled={FIELDS.some(([k, , , min, max, pct]) => wrong(k, min, max, pct))}>Save rules</Button></div>
    </form>
  )
}

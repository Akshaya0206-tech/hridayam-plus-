import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Badge, Button, Card, Facts, Load, PageHeader, Table, Tabs, type Tone } from '../../components/ui'
import { useGet } from '../../hooks'
import { date, dateTime, percent } from '../../utils/format'
import { AiSwitch } from './AiSwitch'

interface Indicator { metric: string; label: string; value: number | null; numerator: number; denominator: number; threshold: string; status: 'ok' | 'breach' | 'too_few' }
interface Group { name: string; indicators: Indicator[] }
interface Site { id: string; name: string; district: string; ai_enabled: boolean; ai_pause_reason: string | null; ai_changed_at: string | null }
interface Data {
  overall: Indicator[]; by_age: Group[]; by_sex: Group[]; by_facility: Group[]; by_device: Group[]; sites: Site[]
  alerts: { id: string; scope: string; metric: string; value: number; threshold: string; sample_size: number; status: string; created_at: string }[]
  model: { name: string; version: string; is_demo: boolean; available: boolean; input_shape: number[] | null; threshold: number | null; notes: string }
}
const STATUS: Record<Indicator['status'], [Tone, string]> = { ok: ['good', 'In range'], breach: ['bad', 'Outside range'], too_few: ['neutral', 'Too few cases'] }

export function AiMonitoring() {
  const { t } = useTranslation()
  const query = useGet<Data>('/monitoring')
  const [split, setSplit] = useState<'by_facility' | 'by_age' | 'by_sex' | 'by_device'>('by_facility')
  const [site, setSite] = useState<Site | null>(null)
  return (
    <>
      <PageHeader title={t('AI Monitoring')} />
      <Alert tone="neutral" title="Proposed monitoring rules, not validated clinical standards" className="mb-4">Values come from simulated results and synthetic patients. Sensitivity and specificity are not shown because most screened patients have no Echo to compare with.</Alert>
      <Load query={query}>
        {(d) => (
          <div className="space-y-6">
            <Card title="Programme indicators" flush><Table rows={d.overall} rowKey={(i) => i.metric} columns={[
              { head: 'Indicator', cell: (i) => i.label }, { head: 'Value', align: 'right', cell: (i) => <strong>{percent(i.value, 1)}</strong> }, { head: 'Cases', align: 'right', cell: (i) => `${i.numerator} of ${i.denominator}` },
              { head: 'Proposed range', cell: (i) => i.threshold }, { head: 'Status', cell: (i) => <Badge tone={STATUS[i.status][0]}>{STATUS[i.status][1]}</Badge> },
            ]} /></Card>
            <Card title="Alerts" flush><Table rows={d.alerts} rowKey={(a) => a.id} empty="No alerts." columns={[
              { head: 'Where', cell: (a) => a.scope }, { head: 'Indicator', cell: (a) => a.metric }, { head: 'Value', align: 'right', cell: (a) => percent(a.value, 1) }, { head: 'Proposed range', cell: (a) => a.threshold },
              { head: 'Raised', cell: (a) => dateTime(a.created_at) }, { head: 'Status', cell: (a) => <Badge tone={a.status === 'open' ? 'bad' : 'good'}>{a.status === 'open' ? 'Open' : 'Cleared'}</Badge> },
            ]} /></Card>
            <Card title="Compare groups">
              <Tabs value={split} onChange={setSplit} options={[['by_facility', 'Facility'], ['by_age', 'Age'], ['by_sex', 'Sex'], ['by_device', 'ECG device']]} />
              <Table rows={d[split]} rowKey={(g) => g.name} columns={[{ head: 'Group', cell: (g) => g.name }, ...d.overall.map((o, i) => ({ head: o.label, align: 'right' as const, cell: (g: Group) => <Cell i={g.indicators[i]} /> }))]} />
              <p className="mt-2 text-xs text-muted">Grey values have fewer than 10 cases and raise no alert.</p>
            </Card>
            <Card title="AI availability by PHC" flush><Table rows={d.sites} rowKey={(s) => s.id} columns={[
              { head: 'PHC', cell: (s) => <>{s.name}<div className="text-xs text-muted">{s.district}</div></> }, { head: 'AI screening', cell: (s) => <><Badge tone={s.ai_enabled ? 'good' : 'warn'}>{s.ai_enabled ? 'On' : 'Paused'}</Badge>{s.ai_pause_reason && <div className="mt-1 text-xs text-muted">{s.ai_pause_reason}</div>}</> },
              { head: 'Last change', cell: (s) => date(s.ai_changed_at) }, { head: '', align: 'right', cell: (s) => <Button size="sm" variant="secondary" onClick={() => setSite(s)}>{s.ai_enabled ? 'Pause' : 'Resume'}</Button> },
            ]} /></Card>
            <Card title="Model in use" action={<Badge tone={d.model.is_demo ? 'warn' : 'info'}>{d.model.is_demo ? 'Demonstration only' : 'Partner model'}</Badge>}>
              <Facts columns={3} items={[['Name', d.model.name], ['Version', d.model.version], ['Available', d.model.available ? 'Yes' : 'No'], ['Input shape', d.model.input_shape?.join(' x ')], ['Prediction threshold', d.model.threshold ?? 'Not applicable to the demo adapter'], ['Notes', d.model.notes]]} />
            </Card>
          </div>
        )}
      </Load>
      {site && <AiSwitch site={site} onClose={() => setSite(null)} />}
    </>
  )
}

function Cell({ i }: { i: Indicator }) {
  if (i.value === null) return <span className="text-muted">-</span>
  return <span title={`${i.numerator} of ${i.denominator}`} className={i.status === 'too_few' ? 'text-muted' : i.status === 'breach' ? 'font-semibold text-bad' : ''}>{percent(i.value)} <span className="text-xs">({i.denominator})</span></span>
}

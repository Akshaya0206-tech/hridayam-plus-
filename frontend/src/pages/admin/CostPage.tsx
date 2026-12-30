import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Bars } from '../../components/charts'
import { Alert, Button, Card, ErrorNote, Field, Load, Metrics, PageHeader, Stat, Table } from '../../components/ui'
import { SourceNote } from '../../features/analytics/Source'
import { useDebounced, useGet } from '../../hooks'
import { api } from '../../services/api'

type Inputs = Record<string, number>
interface Result { lines: { name: string; amount: number; crore: number }[]; total_crore: number; proposed_total_crore: number; per_ecg_screening: number | null }
interface Data { stages: { key: string; name: string; budget_crore: number | null; note?: string }[]; defaults: Inputs; result: Result }
const FIELDS: [string, string][] = [
  ['phcs', 'PHCs'], ['working_days', 'Working days per year'], ['ecgs_per_phc_day', 'ECGs per PHC per day'], ['echos_per_day', 'Echos per day'], ['follow_ups_per_day', 'ASHA follow-ups per day'], ['echo_unit_cost', 'Cost per Echo (₹)'], ['ecg_consumable_cost', 'Consumables per ECG (₹)'],
  ['ai_cost_per_ecg', 'AI software per ECG (₹)'], ['asha_cost_per_follow_up', 'ASHA cost per follow-up (₹)'], ['training_per_phc', 'Training per PHC per year (₹)'], ['equipment_per_phc', 'Equipment per PHC per year (₹)'], ['administration_annual', 'Administration per year (₹)'],
]
const crore = (v: number | null) => (v === null ? 'Not stated' : `₹${v.toFixed(2)} crore`)

export function CostPage() {
  const { t } = useTranslation()
  const query = useGet<Data>('/costs')
  return (
    <>
      <PageHeader title={t('Cost Analysis')} note={<SourceNote kind="projection" />} />
      <Alert tone="warn" title="All figures are proposed estimates" className="mb-4">The stage budgets and the ₹36.94 crore yearly total come from the case proposal. The unit costs below are illustrative and were chosen to add up to that total. Nothing here is actual spending.</Alert>
      <Load query={query}>{(d) => <Content d={d} />}</Load>
    </>
  )
}

function Content({ d }: { d: Data }) {
  const [text, setText] = useState<Record<string, string>>(() => Object.fromEntries(FIELDS.map(([k]) => [k, String(d.defaults[k])])))
  const valid = FIELDS.every(([k]) => text[k].trim() !== '' && +text[k] >= 0)
  const inputs = useDebounced(JSON.stringify(Object.fromEntries(FIELDS.map(([k]) => [k, +text[k]]))))
  const result = useQuery({ queryKey: ['costs', inputs], queryFn: () => api.post<Result>('/costs/calculate', JSON.parse(inputs)), enabled: valid, placeholderData: keepPreviousData, initialData: undefined })
  const r = result.data ?? d.result
  return (
    <div className="space-y-4">
      <Card title="Deployment stages (proposed)" flush><Table rows={d.stages} rowKey={(s) => s.key} columns={[
        { head: 'Stage', cell: (s) => <>{d.stages.indexOf(s) + 1}. {s.name}{s.note && <div className="text-xs text-muted">{s.note}</div>}</> }, { head: 'Estimated budget', align: 'right', cell: (s) => crore(s.budget_crore) }]} /></Card>
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <Card title="Assumptions" action={<Button size="sm" variant="ghost" onClick={() => setText(Object.fromEntries(FIELDS.map(([k]) => [k, String(d.defaults[k])])))}>Reset</Button>}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">{FIELDS.map(([k, label]) => <Field key={k} label={label} error={text[k].trim() === '' || !(+text[k] >= 0) ? 'Enter a number' : undefined}><input className="control" inputMode="decimal" value={text[k]} onChange={(e) => setText({ ...text, [k]: e.target.value })} /></Field>)}</div>
        </Card>
        <div className="space-y-4 lg:col-span-2">
          {result.error && <ErrorNote error={result.error} />}
          <Metrics><Stat label="This scenario, per year" value={crore(r.total_crore)} note="Estimate" /><Stat label="Case proposal, per year" value={crore(r.proposed_total_crore)} note="Estimate at 1,000 PHCs" /><Stat label="Per ECG screening" value={r.per_ecg_screening === null ? '-' : `₹${r.per_ecg_screening.toFixed(0)}`} note="Estimate" /></Metrics>
          <Card title="Estimated yearly operating cost (₹ crore)"><Bars label="Estimated yearly operating cost in crore rupees" x="name" series={[['crore', '₹ crore']]} data={r.lines.map((l) => ({ name: l.name, crore: l.crore }))} /></Card>
        </div>
      </div>
    </div>
  )
}

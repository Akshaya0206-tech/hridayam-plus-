import { useQuery, keepPreviousData } from '@tanstack/react-query'
import { useState } from 'react'
import { Bars } from '../../components/charts'
import { Alert, Button, Card, ErrorNote, Field, Load, Metrics, Stat } from '../../components/ui'
import { useDebounced, useGet } from '../../hooks'
import { api } from '../../services/api'
import { number, percent } from '../../utils/format'
import { Meter } from './CapacityFacts'

interface Inputs { phcs: number; screenings_per_phc: number; echo_capacity: number; prevalence: number; sensitivity: number; specificity: number; audit_fraction: number }
interface Result { screened: number; true_positives: number; false_positives: number; false_negatives: number; true_negatives: number; flagged: number; flag_rate: number; audit_echos: number; echo_demand: number; utilisation: number | null; shortage: number; spare: number }
const FIELDS: [keyof Inputs, string, boolean, number, number][] = [
  ['phcs', 'Number of PHCs', false, 1, 50000], ['screenings_per_phc', 'ECG screenings per PHC per day', false, 0, 200], ['echo_capacity', 'Echo appointments per day', false, 0, 200000],
  ['prevalence', 'Estimated low-EF prevalence (%)', true, 0, 100], ['sensitivity', 'Assumed sensitivity (%)', true, 0, 100], ['specificity', 'Assumed specificity (%)', true, 0, 100], ['audit_fraction', 'Audit of not-flagged cases (%)', true, 0, 100],
]
const toText = (v: Inputs) => Object.fromEntries(FIELDS.map(([k, , pct]) => [k, String(pct ? +(v[k] * 100).toFixed(2) : v[k])])) as Record<keyof Inputs, string>

export function Simulator() {
  const baseline = useGet<{ inputs: Inputs; result: Result }>('/capacity/simulator/baseline')
  return <Load query={baseline}>{(b) => <Panel baseline={b.inputs} />}</Load>
}

function Panel({ baseline }: { baseline: Inputs }) {
  const [text, setText] = useState(() => toText(baseline))
  const wrong = (k: keyof Inputs, min: number, max: number) => text[k].trim() === '' || !(+text[k] >= min && +text[k] <= max) || ((k === 'phcs' || k === 'echo_capacity') && !Number.isInteger(+text[k]))
  const valid = !FIELDS.some(([k, , , min, max]) => wrong(k, min, max))
  const inputs = useDebounced(JSON.stringify(Object.fromEntries(FIELDS.map(([k, , pct]) => [k, pct ? +text[k] / 100 : +text[k]]))))
  const result = useQuery({ queryKey: ['simulator', inputs], queryFn: () => api.post<Result>('/capacity/simulator', JSON.parse(inputs)), enabled: valid, placeholderData: keepPreviousData })
  const r = result.data
  return (
    <div className="space-y-4">
      <Alert tone="warn" title="Simulated projection, not programme data">PHC, screening and Echo numbers follow the case proposal. Prevalence, sensitivity and specificity were chosen by the team to reproduce its totals. They are not measured results or validated model performance.</Alert>
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <Card title="Assumptions" action={<Button size="sm" variant="ghost" onClick={() => setText(toText(baseline))}>Reset</Button>}>
          <div className="space-y-3">{FIELDS.map(([k, label, , min, max]) => <Field key={k} label={label} error={wrong(k, min, max) ? `Enter ${number(min)} to ${number(max)}` : undefined}><input className="control" inputMode="decimal" value={text[k]} onChange={(e) => setText({ ...text, [k]: e.target.value })} /></Field>)}</div>
        </Card>
        <div className="space-y-4 lg:col-span-2">
          {result.error && <ErrorNote error={result.error} />}
          {r && (
            <>
              <Metrics>
                <Stat label="Screened per day" value={number(r.screened)} /><Stat label="Flagged per day" value={number(r.flagged)} note={`${percent(r.flag_rate, 1)} of screenings`} /><Stat label="Audit Echos" value={number(r.audit_echos)} />
                <Stat label="Echo demand per day" value={number(r.echo_demand)} /><Stat label="Expected shortage" value={number(r.shortage)} tone={r.shortage ? 'bad' : undefined} note="Appointments per day" /><Stat label="Spare capacity" value={number(r.spare)} note="Appointments per day" />
              </Metrics>
              <Card title="Capacity use (simulated)">{r.utilisation === null ? <p>Enter an Echo capacity above zero.</p> : <Meter value={r.utilisation} label="Echo demand as a share of daily capacity" />}{r.shortage > 0 && <p className="mt-3">Add Echo capacity or reduce extra high-risk screening. Do not restrict symptomatic patients.</p>}</Card>
              <Card title="Expected screening results per day (simulated)"><Bars label="Expected results per day" x="name" series={[['count', 'Patients per day']]} data={[
                { name: 'True positives', count: r.true_positives }, { name: 'False positives', count: r.false_positives }, { name: 'False negatives', count: r.false_negatives }, { name: 'True negatives', count: r.true_negatives }]} />
                <p className="mt-2 text-xs text-muted">False negatives are patients with low EF whom the tool would miss. This is why a not-flagged result never rules out heart disease.</p></Card>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

import clsx from 'clsx'
import { Alert, Facts } from '../../components/ui'
import type { CapacityRow } from '../../types'
import { percent } from '../../utils/format'

/** Part-of-whole meter. The number is always written next to it. */
export function Meter({ value, label }: { value: number; label: string }) {
  return (
    <div>
      <div className="mb-1 flex justify-between gap-3 text-xs"><span className="text-muted">{label}</span><span className="font-semibold">{percent(value)}</span></div>
      <div className="h-1.5 overflow-hidden rounded-sm bg-line" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.min(1, value) * 100)}>
        <div className={clsx('h-full', value >= 1 ? 'bg-bad' : value >= 0.85 ? 'bg-warn' : 'bg-brand')} style={{ width: `${Math.min(100, value * 100)}%` }} />
      </div>
    </div>
  )
}

export function CapacityFacts({ c }: { c: CapacityRow }) {
  return (
    <div className="space-y-4">
      {c.warnings.map((w) => <Alert key={w} tone="warn">{w}</Alert>)}
      <Meter value={c.committed_utilisation} label={`Expected use of ${c.total_slots} slots over ${c.horizon_days} days`} />
      <Facts columns={3} items={[
        ['Slots still free', c.remaining_slots], ['Booked', c.booked_slots], ['Waiting for booking', c.backlog], ['Reserved for quality audit', c.audit_reserved],
        ['Expected symptomatic demand', c.expected_symptomatic_demand], ['Linked PHCs', c.linked_phcs], ['Expected shortage', c.shortage || 'None'],
        ['Extra high-risk screenings', `${c.allowance_per_phc} per PHC per day (maximum ${c.max_additional_per_phc})`],
      ]} />
    </div>
  )
}

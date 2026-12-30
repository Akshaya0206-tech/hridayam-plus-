import { percent } from '../../utils/format'

/** Each step as a share of the first. Every step is a subset of the one before it. */
export function Funnel({ steps, label }: { steps: { name: string; count: number; note?: string }[]; label: string }) {
  const first = steps[0]?.count ?? 0
  return (
    <ol aria-label={label} className="space-y-3.5">
      {steps.map((s) => {
        const share = first ? s.count / first : 0
        return (
          <li key={s.name}>
            <div className="mb-1 flex items-baseline justify-between gap-3"><span>{s.name}{s.note && <span className="ml-1.5 text-xs text-muted">{s.note}</span>}</span><span className="tabular-nums"><strong className="font-semibold">{s.count}</strong> <span className="ml-1 inline-block w-10 text-right text-xs text-muted">{percent(share)}</span></span></div>
            <div className="h-3 bg-subtle"><div className="h-full rounded-r-sm bg-series-1" style={{ width: `${share * 100}%` }} /></div>
          </li>
        )
      })}
    </ol>
  )
}

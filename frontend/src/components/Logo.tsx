import clsx from 'clsx'

/** Wordmark. `compact` shows only the symbol, for the collapsed sidebar. */
export function Logo({ light, compact }: { light?: boolean; compact?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <img src="/icon.svg" alt={compact ? 'Hridayam Pulse' : ''} className="size-8" />
      {!compact && (
        <span className="leading-tight">
          <span className={clsx('block font-heading text-[0.9375rem] font-semibold', light ? 'text-white' : 'text-ink')}>Hridayam Pulse</span>
          <span className={clsx('block text-xs', light ? 'text-taupe' : 'text-muted')}>Clinical Workspace</span>
        </span>
      )}
    </span>
  )
}
export const DISCLAIMER = 'Demonstration prototype. All patient data and AI outputs are simulated. Not intended for clinical use.'
export const Disclaimer = () => (
  <div role="note" className="z-30 border-b border-warn/30 lg:sticky lg:top-0 lg:h-7 bg-warn-soft px-4 py-1.5 text-center text-xs text-warn-ink">{DISCLAIMER}</div>
)

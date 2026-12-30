import clsx from 'clsx'
import { Check, Minus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { StatusBadge } from '../../components/badges'
import { Card, Disclosure } from '../../components/ui'
import type { Journey, JourneyEvent, JourneyStage } from '../../types'
import { dateTime } from '../../utils/format'

const ROLE: Record<string, string> = { nurse: 'Nurse', medical_officer: 'Medical Officer', echo_doctor: 'Echo doctor', asha: 'ASHA worker', programme_officer: 'Programme Officer' }
const NOTE: Record<JourneyStage['state'], string> = { done: 'Done', current: 'Now', pending: 'Pending', on_hold: 'On hold', not_needed: 'Not needed' }

/**
 * The nine stages of a patient's journey. The server decides each state from recorded events,
 * so nothing here is ever marked done by the browser.
 * `across` lays the stages out in a row when there is room for them.
 */
export function PatientTimeline({ stages, statusLabel, across }: { stages: JourneyStage[]; statusLabel?: string; across?: boolean }) {
  const { t } = useTranslation()
  return (
    <div className="@container">
      <ol aria-label="Patient journey" className={clsx(across && '@4xl:flex')}>
        {stages.map((s, i) => {
          const done = s.state === 'done'
          const now = s.state === 'current'
          return (
            <li key={s.key} aria-current={now ? 'step' : undefined} className={clsx('relative flex gap-3 pb-4 last:pb-0', across && '@4xl:block @4xl:flex-1 @4xl:pr-2 @4xl:pb-0')}>
              {i < stages.length - 1 && <span aria-hidden className={clsx('absolute top-5 bottom-0 left-[9px] w-px', done ? 'bg-brand' : 'bg-rule', across && '@4xl:top-[9px] @4xl:right-0 @4xl:bottom-auto @4xl:left-5 @4xl:h-px @4xl:w-auto')} />}
              <span className={clsx('relative grid size-[19px] shrink-0 place-items-center rounded-full border', done ? 'border-brand bg-brand text-white' : now ? 'border-brand bg-white' : 'border-rule bg-white text-muted')} aria-hidden>
                {done ? <Check className="size-3" strokeWidth={3} /> : now ? <span className="size-2 rounded-full bg-brand" /> : s.state === 'not_needed' && <Minus className="size-3" />}
              </span>
              <span className={clsx('min-w-0 text-xs text-muted', across && '@4xl:mt-2 @4xl:block')}>
                <span className={clsx('block text-[0.8125rem] leading-[19px]', now ? 'font-semibold text-brand' : done ? 'font-medium text-ink' : '')}>{t(s.name)}</span>
                {now ? <span className="block text-ink">{t(NOTE.current)}{statusLabel && `: ${statusLabel}`}</span> : !done && <span className="block">{t(NOTE[s.state])}</span>}
                {done && <><span className="sr-only">{t(NOTE.done)}. </span>{s.at && <span className="block tabular-nums">{dateTime(s.at)}</span>}{s.actor && <span className="block">{s.actor}</span>}</>}
              </span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

/** The stage strip shown at the top of a single record. */
export const JourneyStrip = ({ stages, statusLabel }: { stages: JourneyStage[]; statusLabel: string }) => (
  <Card title="Patient journey" className="mb-6"><PatientTimeline stages={stages} statusLabel={statusLabel} across /></Card>
)

/** The whole journey for one screening: the nine stages, then every recorded step on request. */
export function JourneyCard({ journey: j, open = true }: { journey: Journey; open?: boolean }) {
  return (
    <Disclosure open={open} title={<>Patient journey: {j.code} <StatusBadge status={j.status} label={j.status_label} /></>}>
      <PatientTimeline stages={j.stages} statusLabel={j.status_label} across />
      <details className="mt-4 border-t border-line pt-3">
        <summary className="link w-fit py-1">All recorded steps ({j.events.length})</summary>
        <div className="mt-3"><EventList events={j.events} /></div>
      </details>
    </Disclosure>
  )
}

function EventList({ events }: { events: JourneyEvent[] }) {
  return (
    <ol className="divide-y divide-line">
      {events.map((e) => (
        <li key={e.id} className="grid gap-x-4 py-2 first:pt-0 last:pb-0 sm:grid-cols-[8.5rem_1fr]">
          <span className="text-xs leading-5 text-muted tabular-nums">{dateTime(e.created_at)}</span>
          <span><span className="font-medium">{e.step}</span>{e.detail && <span className="block text-muted">{e.detail}</span>}<span className="block text-xs text-muted">{e.actor} ({ROLE[e.actor_role] ?? e.actor_role})</span></span>
        </li>
      ))}
    </ol>
  )
}
export const Timeline = ({ events }: { events: JourneyEvent[] }) => (
  <Disclosure title={`All recorded steps (${events.length})`}><EventList events={[...events].reverse()} /></Disclosure>
)

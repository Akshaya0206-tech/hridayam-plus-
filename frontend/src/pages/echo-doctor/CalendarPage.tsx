import clsx from 'clsx'
import { ChevronLeft, ChevronRight, Lock } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { PriorityBadge } from '../../components/badges'
import { Badge, Button, Dialog, Empty, Field, Load, PageHeader, Tabs } from '../../components/ui'
import { useAction, useGet } from '../../hooks'
import { api } from '../../services/api'
import type { List, Page, Referral, Slot } from '../../types'
import { addDays, date, isoDate, shortDate, time, weekday } from '../../utils/format'

const monday = (d: Date) => addDays(d, -((d.getDay() + 6) % 7))

export function CalendarPage() {
  const { t } = useTranslation()
  const [view, setView] = useState<'day' | 'week'>(() => (window.innerWidth < 768 ? 'day' : 'week'))
  const [day, setDay] = useState(new Date())
  const [slot, setSlot] = useState<Slot | null>(null)
  const start = view === 'week' ? monday(day) : day
  const days = Array.from({ length: view === 'week' ? 6 : 1 }, (_, i) => isoDate(addDays(start, i)))
  const query = useGet<List<Slot>>(`/slots?date_from=${days[0]}&date_to=${days.at(-1)}`, { refetchInterval: 20_000 })
  const move = (n: number) => setDay(addDays(day, n * (view === 'week' ? 7 : 1)))
  const now = isoDate(new Date())
  return (
    <>
      <PageHeader title={t('Appointment Calendar')} note={view === 'week' ? `${date(days[0])} to ${date(days.at(-1))}` : date(days[0])}>
        <Button variant="secondary" aria-label="Earlier" onClick={() => move(-1)}><ChevronLeft className="size-4" /></Button>
        <Button variant="secondary" onClick={() => setDay(new Date())}>Today</Button>
        <Button variant="secondary" aria-label="Later" onClick={() => move(1)}><ChevronRight className="size-4" /></Button>
      </PageHeader>
      <Tabs value={view} onChange={setView} options={[['week', 'Week'], ['day', 'Day']]} />
      <Load query={query}>
        {(d) => {
          const free = d.items.filter((s) => !s.appointment && !s.is_blocked && !s.is_past).length
          return (
            <>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
                <p className="tabular-nums">{d.items.filter((s) => s.appointment).length} booked, {free} free, {d.items.filter((s) => s.is_blocked).length} closed</p>
                <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted" aria-label="Key">
                  {KEY.map(([style, label]) => <li key={label} className="flex items-center gap-1.5"><span className={clsx('size-3 rounded-sm border', style)} aria-hidden />{label}</li>)}
                </ul>
              </div>
              <div className={clsx('overflow-hidden rounded-md border border-line bg-white', view === 'week' && 'grid lg:grid-cols-3 xl:grid-cols-6')}>
                {days.map((iso) => {
                  const slots = d.items.filter((s) => s.starts_at.startsWith(iso))
                  return (
                    <section key={iso} aria-label={weekday(iso)} className="-mr-px -mb-px min-w-0 border-r border-b border-line">
                      <h2 className={clsx('border-b border-line px-3 py-2.5 text-[0.8125rem] font-medium', iso === now && 'bg-rose text-brand')}>{weekday(iso)}{iso === now && <span className="font-normal"> (today)</span>}</h2>
                      {!slots.length && <Empty>No slots</Empty>}
                      <ul className={clsx('space-y-1.5 p-2', view === 'day' && 'max-w-2xl')}>{slots.map((s) => <li key={s.id}><SlotRow slot={s} onOpen={() => setSlot(s)} /></li>)}</ul>
                    </section>
                  )
                })}
              </div>
            </>
          )
        }}
      </Load>
      {slot && <SlotDialog slot={slot} onClose={() => setSlot(null)} />}
    </>
  )
}

const LOOK = {
  booked: 'border-brand/40 bg-rose', completed: 'border-good/40 bg-good-soft', missed: 'border-bad/50 bg-bad-soft', free: 'border-rule bg-white', closed: 'border-line bg-subtle',
}
const KEY: [string, string][] = [[LOOK.free, 'Available'], [LOOK.booked, 'Booked'], [LOOK.completed, 'Completed'], [LOOK.missed, 'Missed'], [LOOK.closed, 'Closed or past']]

function SlotRow({ slot: s, onOpen }: { slot: Slot; onOpen: () => void }) {
  const a = s.appointment
  if (a) {
    const look = a.status === 'missed' ? 'missed' : a.status === 'completed' ? 'completed' : 'booked'
    return (
      <Link to={`/echo/referrals/${a.referral_id}`} className={clsx('block rounded-md border px-2.5 py-2 hover:border-brand', LOOK[look])}>
        <span className="flex items-center justify-between gap-2 text-xs"><span className="font-semibold tabular-nums">{time(s.starts_at)}</span><PriorityBadge priority={a.priority} /></span>
        <span className="mt-0.5 block truncate font-medium">{a.patient.name ?? 'Name not recorded'}</span>
        <span className="block text-xs tabular-nums">{a.screening_code}</span>
        <span className="flex flex-wrap gap-x-2 text-xs">{look === 'booked' ? 'Booked' : <Badge tone={look === 'missed' ? 'bad' : 'good'}>{look === 'missed' ? 'Missed' : 'Completed'}</Badge>}{a.reschedule_requested && <Badge tone="warn">New date requested</Badge>}</span>
      </Link>
    )
  }
  const off = s.is_past || s.is_blocked
  return (
    <button type="button" disabled={s.is_past} onClick={onOpen} className={clsx('flex min-h-10 w-full items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs', off ? LOOK.closed : LOOK.free, off ? 'text-muted' : 'border-dashed', !s.is_past && 'hover:border-brand')}>
      <span className="font-semibold tabular-nums">{time(s.starts_at)}</span>
      {s.is_blocked ? <span className="flex items-center gap-1"><Lock className="size-3" aria-hidden />Closed</span> : s.is_past ? 'Unused' : 'Available'}
    </button>
  )
}

function SlotDialog({ slot, onClose }: { slot: Slot; onClose: () => void }) {
  const [reason, setReason] = useState('')
  const [referral, setReferral] = useState('')
  const waiting = useGet<Page<Referral>>('/referrals?status=awaiting_booking&status=missed&page_size=100')
  const toggle = useAction(() => api.patch(`/slots/${slot.id}`, { blocked: !slot.is_blocked, reason: reason || null }), { success: slot.is_blocked ? 'Slot opened' : 'Slot closed', onSuccess: onClose })
  const book = useAction(() => api.post(`/referrals/${referral}/book`, { slot_id: slot.id }), { success: 'Echo appointment confirmed', onSuccess: onClose })
  return (
    <Dialog open onClose={onClose} title={`${shortDate(slot.starts_at)}, ${time(slot.starts_at)}`}>
      {slot.is_blocked ? (
        <div className="space-y-4"><p>This slot is closed{slot.block_reason ? `: ${slot.block_reason}` : ''}.</p><div className="flex justify-end"><Button busy={toggle.isPending} onClick={() => toggle.mutate()}>Open slot</Button></div></div>
      ) : (
        <div className="space-y-5">
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); book.mutate() }}>
            <Field label="Book an approved referral" hint={waiting.data?.items.length ? undefined : 'No referrals are waiting for a booking.'}>
              <select className="control" value={referral} onChange={(e) => setReferral(e.target.value)}>
                <option value="">Select a patient</option>
                {waiting.data?.items.map((r) => <option key={r.id} value={r.id}>{r.priority}: {r.patient.name ?? 'Name not recorded'} ({r.screening_code}), by {shortDate(r.target_date)}</option>)}
              </select>
            </Field>
            <div className="flex justify-end"><Button type="submit" disabled={!referral} busy={book.isPending}>Confirm booking</Button></div>
          </form>
          <form className="space-y-3 border-t border-line pt-4" onSubmit={(e) => { e.preventDefault(); toggle.mutate() }}>
            <Field label="Or close this slot" hint="For example: staff training"><input className="control" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
            <div className="flex justify-end"><Button type="submit" variant="secondary" busy={toggle.isPending}>Close slot</Button></div>
          </form>
        </div>
      )}
    </Dialog>
  )
}

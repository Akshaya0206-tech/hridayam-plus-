import clsx from 'clsx'
import { useMemo, useState } from 'react'
import { Alert, Button, Dialog, Empty, Field, Load } from '../../components/ui'
import { toast } from '../../components/toast'
import { useAction, useGet, useOnline } from '../../hooks'
import { api } from '../../services/api'
import { enqueue } from '../../services/sync'
import type { Referral, SlotOptions } from '../../types'
import { date, time, weekday } from '../../utils/format'

/** Books, or reschedules when the referral already has a live appointment. */
export function BookingDialog({ referral, open, onClose, allowWaitlist }: { referral: Referral; open: boolean; onClose: () => void; allowWaitlist?: boolean }) {
  const current = referral.appointment?.status === 'booked' ? referral.appointment : null
  return (
    <Dialog open={open} onClose={onClose} title={`${current ? 'Reschedule' : 'Book'} Echo for ${referral.screening_code}`} wide>
      <Picker referral={referral} onClose={onClose} allowWaitlist={allowWaitlist} />
    </Dialog>
  )
}

function Picker({ referral, onClose, allowWaitlist }: { referral: Referral; onClose: () => void; allowWaitlist?: boolean }) {
  const current = referral.appointment?.status === 'booked' ? referral.appointment : null
  const query = useGet<SlotOptions>(`/referrals/${referral.id}/slots`)
  const online = useOnline()
  const [slot, setSlot] = useState<{ id: string; starts_at: string; facility: string } | null>(null)
  const [reason, setReason] = useState('')
  const book = useAction(
    () => current ? api.post(`/appointments/${current.id}/reschedule`, { slot_id: slot!.id, reason }) : api.post(`/referrals/${referral.id}/book`, { slot_id: slot!.id }),
    { success: current ? 'Appointment rescheduled' : 'Echo appointment confirmed', onSuccess: onClose },
  )
  const wait = useAction(() => api.post(`/referrals/${referral.id}/waitlist`), { success: 'Kept on the waiting list. The programme team has been told.', onSuccess: onClose })

  async function request() {
    await enqueue('booking_request', `Booking request for ${referral.screening_code}: ${date(slot!.starts_at)}, ${time(slot!.starts_at)}`, { referral_id: referral.id, slot_id: slot!.id })
    toast.success('Request saved. The booking is NOT confirmed until the server accepts it.')
    onClose()
  }

  return (
    <Load query={query}>
      {(data) => (
        <div className="space-y-4">
          <p>Priority <strong>{data.priority}</strong>. Target date <strong>{date(data.target_date)}</strong>.{current && <> Current time: {date(current.starts_at)}, {time(current.starts_at)}.</>}</p>
          {data.shortage && <Alert tone="warn" title="No free slot before the target date">Choose the earliest later slot, or keep the patient on the waiting list. If the patient's condition changes, arrange urgent assessment.</Alert>}
          {data.facilities.map((f) => (
            <FacilitySlots key={f.echo_facility_id} facility={f} selected={slot?.id} onSelect={(s) => setSlot({ ...s, facility: f.name })} />
          ))}
          {current && <Field label="Reason for change" required><input className="control" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>}
          {!online && <Alert tone="warn">You are offline. You can save a request, but only the server can confirm a booking.</Alert>}
          <div className="sticky bottom-0 -mx-4 -mb-4 flex flex-wrap items-center justify-end gap-2 border-t border-line bg-white p-4">
            {slot && <span className="mr-auto">{slot.facility}, {weekday(slot.starts_at)}, {time(slot.starts_at)}</span>}
            {allowWaitlist && data.shortage && !current && <Button variant="secondary" busy={wait.isPending} onClick={() => wait.mutate()}>Keep on waiting list</Button>}
            {online || current
              ? <Button disabled={!slot || !online || (!!current && reason.trim().length < 5)} busy={book.isPending} onClick={() => book.mutate()}>{current ? 'Confirm new time' : 'Confirm booking'}</Button>
              : <Button disabled={!slot} onClick={() => void request()}>Save booking request</Button>}
          </div>
        </div>
      )}
    </Load>
  )
}

function FacilitySlots({ facility, selected, onSelect }: { facility: SlotOptions['facilities'][number]; selected?: string; onSelect: (s: { id: string; starts_at: string }) => void }) {
  const days = useMemo(() => {
    const groups = new Map<string, typeof facility.slots>()
    for (const s of facility.slots) groups.set(s.starts_at.slice(0, 10), [...(groups.get(s.starts_at.slice(0, 10)) ?? []), s])
    return [...groups]
  }, [facility])
  return (
    <section className="rounded-md border border-line">
      <h3 className="border-b border-line bg-page px-3 py-2 font-medium">{facility.name}{facility.rank === 1 && <span className="ml-2 text-xs font-normal text-muted">Nearest linked facility</span>}</h3>
      {!days.length && <Empty>{facility.equipment_status === 'working' ? 'No free slots.' : 'Echo equipment is under maintenance.'}</Empty>}
      <div className="max-h-64 space-y-3 overflow-y-auto p-3">
        {days.map(([day, slots]) => (
          <div key={day}>
            <div className="mb-1.5 text-xs text-muted">{weekday(day)}{!slots[0].within_target && ' (after target date)'}</div>
            <div className="flex flex-wrap gap-2">
              {slots.map((s) => (
                <button key={s.id} type="button" aria-pressed={selected === s.id} onClick={() => onSelect(s)}
                  className={clsx('min-h-9 rounded-md border px-3', selected === s.id ? 'border-brand bg-brand text-white' : 'border-edge bg-white hover:border-brand')}>{time(s.starts_at)}</button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

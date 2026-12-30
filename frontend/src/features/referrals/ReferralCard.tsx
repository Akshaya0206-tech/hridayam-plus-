import { CalendarClock, Printer } from 'lucide-react'
import { useState } from 'react'
import { PriorityBadge, ReferralBadge } from '../../components/badges'
import { Badge, Button, Card, Dialog, Facts, Field } from '../../components/ui'
import { useAction } from '../../hooks'
import { api } from '../../services/api'
import type { Referral, Screening } from '../../types'
import { date, dateTime } from '../../utils/format'
import { BookingDialog } from './BookingDialog'

export function ReferralCard({ referral: r, screening, canBook, allowWaitlist }: { referral: Referral; screening?: Screening; canBook?: boolean; allowWaitlist?: boolean }) {
  const [dialog, setDialog] = useState<'book' | 'cancel' | 'summary' | null>(null)
  const booked = r.appointment?.status === 'booked'
  const needsBooking = r.status === 'awaiting_booking' || r.status === 'missed'
  return (
    <Card title={<span className="flex items-center gap-2 whitespace-nowrap">Echo referral {r.code} <PriorityBadge priority={r.priority} /></span>} action={<ReferralBadge status={r.status} />}>
      <Facts items={[
        ['Approved by', `${r.approved_by}, ${dateTime(r.approved_at)}`], ['Target date', `${date(r.target_date)} (scheduling target)`],
        ['Echo facility', r.echo_facility], ['Appointment', r.appointment ? `${dateTime(r.appointment.starts_at)}${r.appointment.status === 'missed' ? ' (missed)' : ''}` : 'Not booked'],
        ['Priority basis', r.priority_reason], ['Notes', r.notes],
      ]} />
      <div className="mt-3 flex flex-wrap gap-2">
        {r.is_audit && <Badge tone="info">Quality audit Echo</Badge>}
        {r.appointment?.reschedule_requested && <Badge tone="warn">New date requested by ASHA worker</Badge>}
      </div>
      <div className="no-print mt-4 flex flex-wrap gap-2">
        {canBook && needsBooking && <Button icon={CalendarClock} onClick={() => setDialog('book')}>{r.status === 'missed' ? 'Book new date' : 'Book Echo'}</Button>}
        {canBook && booked && <Button variant="secondary" icon={CalendarClock} onClick={() => setDialog('book')}>Reschedule</Button>}
        {canBook && booked && <Button variant="ghost" onClick={() => setDialog('cancel')}>Cancel appointment</Button>}
        {screening && <Button variant="secondary" icon={Printer} onClick={() => setDialog('summary')}>Referral summary</Button>}
      </div>
      <BookingDialog referral={r} open={dialog === 'book'} onClose={() => setDialog(null)} allowWaitlist={allowWaitlist} />
      {r.appointment && <CancelDialog id={r.appointment.id} open={dialog === 'cancel'} onClose={() => setDialog(null)} />}
      {screening && <Dialog open={dialog === 'summary'} onClose={() => setDialog(null)} title="Referral summary" wide><Summary r={r} s={screening} /></Dialog>}
    </Card>
  )
}

function CancelDialog({ id, open, onClose }: { id: string; open: boolean; onClose: () => void }) {
  const [reason, setReason] = useState('')
  const cancel = useAction(() => api.post(`/appointments/${id}/cancel`, { reason }), { success: 'Appointment cancelled. The referral still needs a booking.', onSuccess: onClose })
  return (
    <Dialog open={open} onClose={onClose} title="Cancel appointment">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); cancel.mutate() }}>
        <p>The slot is released. The referral stays approved and goes back to the booking list.</p>
        <Field label="Reason" required hint="At least 5 characters"><input className="control" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Keep appointment</Button><Button type="submit" variant="danger" busy={cancel.isPending} disabled={reason.trim().length < 5}>Cancel appointment</Button></div>
      </form>
    </Dialog>
  )
}

function Summary({ r, s }: { r: Referral; s: Screening }) {
  return (
    <div className="space-y-4">
      <Facts items={[
        ['Referral', r.code], ['Screening', r.screening_code], ['Patient', `${r.patient.name ?? 'Name not recorded'}, ${s.age} years, ${r.patient.gender}`], ['From', r.from_facility],
        ['To', r.echo_facility], ['Appointment', r.appointment ? dateTime(r.appointment.starts_at) : 'Not booked'], ['Priority', `${r.priority}, target ${date(r.target_date)}`], ['Approved by', r.approved_by],
        ['History', s.history?.conditions.map((c) => c.label).join(', ') || 'None recorded'], ['Symptoms', [...(s.symptoms?.items.map((c) => c.label) ?? []), s.symptoms?.other].filter(Boolean).join(', ') || 'None reported'],
        ['Request', 'Echocardiography to assess left ventricular function'], ['Notes', r.notes],
      ]} />
      <p className="text-xs text-muted">Demonstration document with synthetic data. Not for clinical use.</p>
      <Button className="no-print" icon={Printer} onClick={() => window.print()}>Print</Button>
    </div>
  )
}

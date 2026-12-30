import { CalendarDays } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { PriorityBadge, ReferralBadge } from '../../components/badges'
import { Bars } from '../../components/charts'
import { Card, Empty, LinkButton, Load, Metrics, PageHeader, Stat, Table } from '../../components/ui'
import { useGet, useRules } from '../../hooks'
import type { AppointmentRow, List, Page, Priority, Referral, Slot } from '../../types'
import { date, time, today } from '../../utils/format'
import { SubmitList } from './SubmitList'

interface Data { today: number; open_slots_7_days: number; pending: number; awaiting_booking: number; completed: number; missed: number; by_priority: Record<Priority, number> }

export function EchoOverview() {
  const { t } = useTranslation()
  const rules = useRules()
  const board = useGet<Data>('/dashboards/echo', { refetchInterval: 20_000 })
  const waiting = useGet<Page<Referral>>('/referrals?status=awaiting_booking&status=missed&page_size=8')
  const slots = useGet<List<Slot>>(`/slots?date_from=${today()}&date_to=${today()}`, { refetchInterval: 20_000 })
  return (
    <>
      <PageHeader title={t('Echo overview')} note={date(today())}><LinkButton to="/echo/calendar" icon={CalendarDays}>Open calendar</LinkButton></PageHeader>
      <Load query={board}>
        {(d) => (
          <Metrics className="mb-6">
            <Stat label="Appointments today" value={d.today} to="/echo/calendar" />
            <Stat label="Available slots, 7 days" value={d.open_slots_7_days} to="/echo/calendar" />
            <Stat label="Pending examinations" value={d.pending} />
            <Stat label="Needs a booking" value={d.awaiting_booking} />
            <Stat label="Missed" value={d.missed} tone={d.missed ? 'bad' : undefined} />
            <Stat label="Completed examinations" value={d.completed} to="/echo/completed" />
          </Metrics>
        )}
      </Load>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          <SubmitList />
          <Card title="Patients to book" flush>
            <Load query={waiting}>{(d) => <Table rows={d.items} rowKey={(r) => r.id} empty="Every referral has an appointment." columns={[
              { head: 'Patient', cell: (r) => <><span className="font-medium">{r.patient.name ?? 'Name not recorded'}</span><div className="text-xs text-muted">{r.screening_code}</div></> },
              { head: 'Priority', cell: (r) => <PriorityBadge priority={r.priority} /> },
              { head: 'Book by', cell: (r) => date(r.target_date) }, { head: 'Status', cell: (r) => <ReferralBadge status={r.status} /> },
              { head: '', align: 'right', cell: (r) => <LinkButton size="sm" variant="secondary" to={`/echo/referrals/${r.id}`}>{r.status === 'missed' ? 'Rebook' : 'Book'}</LinkButton> }]} />}</Load>
          </Card>
        </div>
        <div className="min-w-0 space-y-6">
          <Card title="Today's queue" flush>
            <Load query={slots}>{(d) => <TodayList rows={d.items.flatMap((s) => (s.appointment ? [s.appointment] : []))} />}</Load>
          </Card>
          <Card title="Open referrals by priority">
            <Load query={board}>{(d) => (
              <Bars label="Open referrals by priority" x="name" series={[['count', 'Open referrals']]} data={(['P1', 'P2', 'P3'] as const).map((p) => ({ name: `${p}: ${rules.data?.priority_targets_days[p] ?? '-'} days`, count: d.by_priority[p] }))} />
            )}</Load>
            <p className="mt-2 text-xs text-muted">Targets are for stable patients and never replace emergency care.</p>
          </Card>
        </div>
      </div>
    </>
  )
}

function TodayList({ rows }: { rows: AppointmentRow[] }) {
  if (!rows.length) return <Empty>No appointments today.</Empty>
  return (
    <ul className="divide-y divide-line">{rows.map((a) => (
      <li key={a.id}><Link to={`/echo/referrals/${a.referral_id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-page">
        <span className="w-16 shrink-0 font-medium tabular-nums">{time(a.starts_at)}</span>
        <span className="min-w-0 flex-1"><span className="block truncate">{a.patient.name ?? 'Name not recorded'}</span><span className="block text-xs text-muted">{a.screening_code}, {a.status === 'booked' ? 'booked' : a.status}</span></span>
        <PriorityBadge priority={a.priority} />
      </Link></li>))}</ul>
  )
}

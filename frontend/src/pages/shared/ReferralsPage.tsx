import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { PriorityBadge, ReferralBadge } from '../../components/badges'
import { Badge, Card, Load, PageHeader, Pager, Table, Tabs } from '../../components/ui'
import { useGet } from '../../hooks'
import { query } from '../../services/api'
import type { Page, Referral } from '../../types'
import { date, dateTime, today } from '../../utils/format'

type View = 'active' | 'awaiting_booking' | 'booked' | 'missed' | 'completed'
const VIEWS: [View, string][] = [['active', 'All active'], ['awaiting_booking', 'Needs booking'], ['booked', 'Booked'], ['missed', 'Missed'], ['completed', 'Completed']]

export function ReferralsPage({ link, heading = 'Referrals', note, showFrom }: { link: (r: Referral) => string; heading?: string; note?: string; showFrom?: boolean }) {
  const { t } = useTranslation()
  const [view, setView] = useState<View>('active')
  const [priority, setPriority] = useState('')
  const [page, setPage] = useState(1)
  const list = useGet<Page<Referral>>(`/referrals${query({ status: view === 'active' ? ['awaiting_booking', 'booked', 'missed'] : [view], priority, page, page_size: 15 })}`, { keep: true, refetchInterval: 20_000 })
  return (
    <>
      <PageHeader title={t(heading)} note={note}>
        <select aria-label="Priority" className="control w-auto!" value={priority} onChange={(e) => { setPriority(e.target.value); setPage(1) }}>
          <option value="">All priorities</option><option value="P1">P1: within 7 days</option><option value="P2">P2: within 14 days</option><option value="P3">P3: within 30 days</option>
        </select>
      </PageHeader>
      <Tabs value={view} onChange={(v) => { setView(v); setPage(1) }} options={VIEWS} />
      <Card flush>
        <Load query={list}>{(d) => <><Table rows={d.items} rowKey={(r) => r.id} empty="No referrals here." columns={[
          { head: 'Priority', cell: (r) => <PriorityBadge priority={r.priority} /> },
          { head: 'Referral', cell: (r) => <><Link className="link" to={link(r)}>{r.screening_code}</Link><div className="text-xs text-muted">{r.code}</div></> },
          { head: 'Patient', cell: (r) => <>{r.patient.name ?? 'Name not recorded'}<div className="text-xs text-muted">{r.patient.age} years</div></> },
          { head: showFrom ? 'From' : 'Echo facility', cell: (r) => (showFrom ? r.from_facility : r.echo_facility) },
          { head: 'Target date', cell: (r) => <>{date(r.target_date)}{r.status !== 'completed' && r.target_date < today() && <div><Badge tone="bad">Overdue</Badge></div>}</> },
          { head: 'Appointment', cell: (r) => <>{r.appointment ? dateTime(r.appointment.starts_at) : '-'}{r.appointment?.reschedule_requested && <div><Badge tone="warn">New date requested</Badge></div>}</> },
          { head: 'Status', cell: (r) => <ReferralBadge status={r.status} /> },
        ]} /><Pager page={d.page} size={d.page_size} total={d.total} onChange={setPage} /></>}</Load>
      </Card>
    </>
  )
}

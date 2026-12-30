import { PriorityBadge } from '../../components/badges'
import { Badge, Card, LinkButton, Load, Table } from '../../components/ui'
import { useGet } from '../../hooks'
import type { Page, Referral } from '../../types'
import { dateTime } from '../../utils/format'

/** Booked patients without a final result, soonest first. */
export function SubmitList({ day, title = 'Patients to examine', empty = 'No examinations are waiting for a result.' }: { day?: string; title?: string; empty?: string }) {
  const list = useGet<Page<Referral>>('/referrals?status=booked&page_size=100')
  return (
      <Card title={title} flush>
        <Load query={list}>{(d) => <Table rows={d.items.filter((r) => !day || r.appointment?.starts_at.startsWith(day)).sort((a, b) => (a.appointment?.starts_at ?? '').localeCompare(b.appointment?.starts_at ?? ''))} rowKey={(r) => r.id} empty={empty} columns={[
          { head: 'Appointment', cell: (r) => dateTime(r.appointment?.starts_at) }, { head: 'Patient', cell: (r) => <>{r.patient.name ?? 'Name not recorded'}<div className="text-xs text-muted">{r.screening_code}</div></> },
          { head: 'Priority', cell: (r) => <PriorityBadge priority={r.priority} /> }, { head: 'From', cell: (r) => r.from_facility },
          { head: '', align: 'right', cell: (r) => <span className="inline-flex items-center gap-2">{r.result && <Badge tone="warn">Draft saved</Badge>}<LinkButton size="sm" to={`/echo/referrals/${r.id}`}>Enter result</LinkButton></span> },
        ]} />}</Load>
      </Card>
  )
}

import { useTranslation } from 'react-i18next'
import { PriorityBadge } from '../../components/badges'
import { Card, Load, PageHeader, Table } from '../../components/ui'
import { FilterBar, useFilters } from '../../features/analytics/Filters'
import { SourceNote } from '../../features/analytics/Source'
import { useGet, useRules } from '../../hooks'
import { query } from '../../services/api'
import type { Priority } from '../../types'

interface Data {
  by_priority: { priority: Priority; referrals: number; completed: number; within_target: number; average_wait_days: number | null; waiting_booking: number; missed: number; overdue: number }[]
  by_echo_facility: { name: string; referrals: number; awaiting_booking: number; booked: number; completed: number; missed: number; cancelled: number }[]
}

export function ReferralPerformance() {
  const { t } = useTranslation()
  const rules = useRules()
  const [filters, setFilters] = useFilters()
  const data = useGet<Data>(`/analytics/referrals${query({ ...filters })}`, { keep: true })
  return (
    <>
      <PageHeader title={t('Referral Performance')} note={<><SourceNote /> Priority targets are proposed scheduling goals for stable patients.</>} />
      <FilterBar value={filters} onChange={setFilters} />
      <Load query={data}>
        {(d) => (
          <div className="space-y-4">
            <Card title="By priority" flush><Table rows={d.by_priority} rowKey={(r) => r.priority} columns={[
              { head: 'Priority', cell: (r) => <span className="flex items-center gap-2 whitespace-nowrap"><PriorityBadge priority={r.priority} />within {rules.data?.priority_targets_days[r.priority]} days</span> },
              { head: 'Referrals', align: 'right', cell: (r) => r.referrals }, { head: 'Completed', align: 'right', cell: (r) => r.completed },
              { head: 'Completed in target', align: 'right', cell: (r) => (r.completed ? `${r.within_target} of ${r.completed}` : '-') }, { head: 'Average wait (days)', align: 'right', cell: (r) => r.average_wait_days ?? '-' },
              { head: 'Needs booking', align: 'right', cell: (r) => r.waiting_booking }, { head: 'Missed', align: 'right', cell: (r) => r.missed }, { head: 'Overdue', align: 'right', cell: (r) => <span className={r.overdue ? 'font-semibold text-bad' : ''}>{r.overdue}</span> },
            ]} /></Card>
            <Card title="By Echo facility" flush><Table rows={d.by_echo_facility} rowKey={(r) => r.name} empty="No referrals match these filters." columns={[
              { head: 'Facility', cell: (r) => r.name, sort: (r) => r.name }, { head: 'Referrals', align: 'right', cell: (r) => r.referrals, sort: (r) => r.referrals }, { head: 'Needs booking', align: 'right', cell: (r) => r.awaiting_booking, sort: (r) => r.awaiting_booking }, { head: 'Booked', align: 'right', cell: (r) => r.booked, sort: (r) => r.booked },
              { head: 'Completed', align: 'right', cell: (r) => r.completed, sort: (r) => r.completed }, { head: 'Missed', align: 'right', cell: (r) => r.missed, sort: (r) => r.missed }, { head: 'Cancelled', align: 'right', cell: (r) => r.cancelled, sort: (r) => r.cancelled },
            ]} /></Card>
          </div>
        )}
      </Load>
    </>
  )
}

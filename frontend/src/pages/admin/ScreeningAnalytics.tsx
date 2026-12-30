import { useTranslation } from 'react-i18next'
import { Bars } from '../../components/charts'
import { Card, Empty, Load, PageHeader, Table, type Column } from '../../components/ui'
import { FilterBar, useFilters } from '../../features/analytics/Filters'
import { SourceNote } from '../../features/analytics/Source'
import { useGet, useRules } from '../../hooks'
import { query } from '../../services/api'
import type { Counts } from '../../types'

type Group = { name: string } & Counts
interface Data { totals: Counts; outcomes: Record<string, number>; status: Record<string, number>; category: Record<string, number>; by_phc: Group[]; by_age: Group[]; by_gender: Group[] }
const COLUMNS: Column<Group>[] = [
  { head: 'Group', cell: (r) => r.name, sort: (r) => r.name }, { head: 'Screened', align: 'right', cell: (r) => r.screened, sort: (r) => r.screened }, { head: 'Flagged', align: 'right', cell: (r) => r.flagged, sort: (r) => r.flagged },
  { head: 'Referrals', align: 'right', cell: (r) => r.referrals, sort: (r) => r.referrals }, { head: 'Echos completed', align: 'right', cell: (r) => r.echo_completed, sort: (r) => r.echo_completed }, { head: 'Confirmed low EF', align: 'right', cell: (r) => r.confirmed_low_ef, sort: (r) => r.confirmed_low_ef },
]
const CATEGORY: Record<string, string> = { symptomatic: 'Symptomatic', high_risk: 'Additional high-risk', not_assessed: 'Not eligible or not assessed' }

export function ScreeningAnalytics() {
  const { t } = useTranslation()
  const rules = useRules()
  const [filters, setFilters] = useFilters()
  const data = useGet<Data>(`/analytics/screening${query({ ...filters })}`, { keep: true })
  return (
    <>
      <PageHeader title={t('Screening Analytics')} note={<SourceNote />} />
      <FilterBar value={filters} onChange={setFilters} />
      <Load query={data}>
        {(d) => !d.totals.registered ? <Card><Empty>No screenings match these filters.</Empty></Card> : (
          <div className="space-y-4">
            <div className="grid gap-4 lg:grid-cols-2">
              <Card title="AI results (simulated)"><Bars label="AI results" x="name" series={[['count', 'Screenings']]} data={[['Flagged', 'flagged'], ['Not flagged', 'not_flagged'], ['Cannot read', 'cannot_read'], ['No result', 'no_result']].map(([name, k]) => ({ name, count: d.outcomes[k] }))} /></Card>
              <Card title="Reason for screening"><Bars label="Reason for screening" x="name" series={[['count', 'Screenings']]} data={Object.entries(d.category).map(([k, count]) => ({ name: CATEGORY[k] ?? k, count }))} /></Card>
            </div>
            <Card title="Screened and flagged by PHC"><Bars label="Screened and flagged by PHC" x="name" series={[['screened', 'Screened'], ['flagged', 'AI-flagged (simulated)']]} data={d.by_phc.map(({ name, screened, flagged }) => ({ name, screened, flagged }))} /></Card>
            <Card title="PHCs" flush><Table rows={d.by_phc} rowKey={(r) => r.name} columns={COLUMNS} /></Card>
            <div className="grid gap-4 lg:grid-cols-2">
              <Card title="Age group" flush><Table rows={d.by_age} rowKey={(r) => r.name} columns={COLUMNS.slice(0, 4)} /></Card>
              <Card title="Gender" flush><Table rows={d.by_gender} rowKey={(r) => r.name} columns={COLUMNS.slice(0, 4)} /></Card>
            </div>
            <Card title="Where patients are now" flush><Table rows={Object.entries(d.status).sort((a, b) => b[1] - a[1])} rowKey={([k]) => k} columns={[{ head: 'Status', cell: ([k]) => rules.data?.statuses[k] ?? k }, { head: 'Patients', align: 'right', cell: ([, n]) => n }]} /></Card>
          </div>
        )}
      </Load>
    </>
  )
}

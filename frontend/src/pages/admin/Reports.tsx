import { Download } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button, Card, PageHeader } from '../../components/ui'
import { FilterBar, useFilters } from '../../features/analytics/Filters'
import { useAction } from '../../hooks'
import { api, query } from '../../services/api'

const REPORTS: [string, string, string][] = [
  ['screening-by-phc', 'Screening by PHC', 'Screened, flagged, referred, completed and confirmed counts for each PHC.'], ['screening-by-district', 'Screening by district', 'The same counts for each district.'],
  ['referral-performance', 'Referral performance', 'Completion, waiting time and overdue referrals by priority.'], ['capacity', 'Echo capacity', 'Current slots, backlog and allowance for each Echo facility. Filters do not apply.'],
]

export function Reports() {
  const { t } = useTranslation()
  const [filters, setFilters] = useFilters()
  const download = useAction((kind: string) => api.download(`/reports/${kind}.csv${query({ ...filters })}`, `${kind}.csv`), { success: 'Report downloaded' })
  return (
    <>
      <PageHeader title={t('Reports')} note="CSV files with counts only. They contain no patient names or phone numbers." />
      <FilterBar value={filters} onChange={setFilters} />
      <Card flush><ul className="divide-y divide-line">{REPORTS.map(([key, name, text]) => (
        <li key={key} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"><div><div className="font-medium">{name}</div><div className="text-muted">{text}</div></div>
          <Button variant="secondary" icon={Download} busy={download.isPending && download.variables === key} onClick={() => download.mutate(key)}>Download CSV</Button></li>))}</ul></Card>
    </>
  )
}

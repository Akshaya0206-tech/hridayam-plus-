import { useTranslation } from 'react-i18next'
import { Alert, Card, LinkButton, Load, PageHeader } from '../../components/ui'
import { CapacityFacts } from '../../features/capacity/CapacityFacts'
import { useGet } from '../../hooks'
import type { CapacityRow, List } from '../../types'

export function EchoCapacity() {
  const { t } = useTranslation()
  const query = useGet<List<CapacityRow>>('/echo/capacity')
  return (
    <>
      <PageHeader title={t('Capacity Management')} note="Open or close single slots in the calendar. The Programme Officer sets daily capacity and working hours."><LinkButton to="/echo/calendar" variant="secondary">Open calendar</LinkButton></PageHeader>
      <Load query={query}>{(d) => <div className="space-y-4">{d.items.map((c) => <Card key={c.echo_facility_id} title={`${c.name}: ${c.daily_slots} slots a day`}><CapacityFacts c={c} /></Card>)}
        <Alert tone="info">Capacity only changes how many people without symptoms are invited for extra screening. It never blocks a symptomatic patient or a doctor's referral.</Alert></div>}</Load>
    </>
  )
}

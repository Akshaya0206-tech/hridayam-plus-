import { useTranslation } from 'react-i18next'
import { Card, Empty, Load, PageHeader } from '../../components/ui'
import { TaskCard } from '../../features/follow-up/TaskCard'
import { useGet } from '../../hooks'
import type { List, Task } from '../../types'

/** One card per patient, showing the most current task. Open tasks come first from the server. */
export function MyPatients() {
  const { t } = useTranslation()
  const query = useGet<List<Task>>('/follow-ups')
  return (
    <>
      <PageHeader title={t('My Patients')} />
      <Load query={query}>
        {(d) => {
          const latest = [...new Map([...d.items].reverse().map((x) => [x.screening_code, x])).values()].sort((a, b) => a.patient_name.localeCompare(b.patient_name))
          return latest.length ? <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{latest.map((x) => <TaskCard key={x.id} task={x} />)}</div> : <Card><Empty>{t('Nothing here.')}</Empty></Card>
        }}
      </Load>
    </>
  )
}

import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Card, Empty, Load, PageHeader, Tabs } from '../../components/ui'
import { TaskCard } from '../../features/follow-up/TaskCard'
import { useGet, useQueue } from '../../hooks'
import type { List, Task } from '../../types'

export function TaskList({ heading, filter = () => true, withTabs }: { heading: string; filter?: (t: Task) => boolean; withTabs?: boolean }) {
  const { t } = useTranslation()
  const [view, setView] = useState<'open' | 'completed'>('open')
  const query = useGet<List<Task>>('/follow-ups')
  const queued = useQueue()
  return (
    <>
      <PageHeader title={t(heading)} />
      {withTabs && <Tabs value={view} onChange={setView} options={[['open', t('Pending follow-ups')], ['completed', t('Completed')]]} />}
      <Load query={query}>
        {(d) => {
          const rows = d.items.filter(filter).filter((x) => !withTabs || x.status === view)
          return rows.length ? <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{rows.map((x) => <TaskCard key={x.id} task={x} waiting={queued.some((q) => q.payload.task_id === x.id)} />)}</div> : <Card><Empty>{t('Nothing here.')}</Empty></Card>
        }}
      </Load>
    </>
  )
}

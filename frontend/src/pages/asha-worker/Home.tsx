import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Load, Metrics, PageHeader, Section, Stat } from '../../components/ui'
import { TaskCard } from '../../features/follow-up/TaskCard'
import { useGet, useOnline, useQueue, useSession } from '../../hooks'
import { lastSync } from '../../services/sync'
import type { List, Task } from '../../types'
import { dateTime, today } from '../../utils/format'

interface Summary { patients: number; upcoming: number; missed: number; pending: number; completed: number }

export function AshaHome() {
  const { t } = useTranslation()
  const { user } = useSession()!
  const summary = useGet<Summary>('/follow-ups/summary', { refetchInterval: 20_000 })
  const tasks = useGet<List<Task>>('/follow-ups?status=open')
  const queued = useQueue()
  const online = useOnline()
  const cards = (rows: Task[]): ReactNode => <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{rows.map((x) => <TaskCard key={x.id} task={x} waiting={queued.some((q) => q.payload.task_id === x.id)} />)}</div>
  return (
    <>
      <PageHeader title={`${t('Hello')}, ${user.name}`} />
      {(!online || queued.length > 0) && (
        <Alert tone="warn" className="mb-4 text-base" title={online ? t('Waiting to sync') : t('You are offline')}>
          {t('Your updates are kept on this phone and sent when you are online.')} {lastSync() && `${t('Last synchronised')}: ${dateTime(lastSync())}`}
        </Alert>
      )}
      <Load query={tasks}>
        {(d) => {
          const urgent = (x: Task) => x.kind === 'missed_echo' || x.due_date <= today()
          const now = d.items.filter(urgent).sort((a, b) => a.due_date.localeCompare(b.due_date))
          const later = d.items.filter((x) => !urgent(x))
          return (
            <div className="space-y-8">
              <Section title={`${t("Today's tasks")} (${now.length})`}>{now.length ? cards(now) : <p className="rounded-md border border-line bg-white p-4 text-base text-muted">{t('No tasks today.')}</p>}</Section>
              {later.length > 0 && <Section title={`${t('Upcoming')} (${later.length})`}>{cards(later)}</Section>}
            </div>
          )
        }}
      </Load>
      <Load query={summary}>
        {(d) => (
          <Metrics className="mt-8">
            <Stat label={t('Pending follow-ups')} value={d.pending} to="/asha/tasks" />
            <Stat label={t('Upcoming Echo')} value={d.upcoming} to="/asha/upcoming" />
            <Stat label={t('Missed Echo')} value={d.missed} tone={d.missed ? 'bad' : undefined} to="/asha/missed" />
            <Stat label={t('Assigned patients')} value={d.patients} to="/asha/patients" />
          </Metrics>
        )}
      </Load>
    </>
  )
}

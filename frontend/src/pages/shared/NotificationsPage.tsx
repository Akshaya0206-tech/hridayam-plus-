import clsx from 'clsx'
import { CheckCheck } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { Badge, Button, Card, Empty, Load, PageHeader, Pager, Tabs } from '../../components/ui'
import { useAction, useGet } from '../../hooks'
import { api, query } from '../../services/api'
import type { Notice, Page } from '../../types'
import { dateTime } from '../../utils/format'

export function NotificationsPage() {
  const { t } = useTranslation()
  const go = useNavigate()
  const [page, setPage] = useState(1)
  const [view, setView] = useState<'all' | 'unread'>('all')
  const list = useGet<Page<Notice>>(`/notifications${query({ page, unread_only: view === 'unread' })}`, { keep: true })
  const readAll = useAction(() => api.post('/notifications/read-all'), { success: 'All notifications marked as read' })
  const open = useAction((n: Notice) => (n.read_at ? Promise.resolve(n) : api.post<Notice>(`/notifications/${n.id}/read`)), { onSuccess: (n) => { if (n.link) go(n.link) } })
  return (
    <>
      <PageHeader title={t('Notifications')}><Button variant="secondary" icon={CheckCheck} busy={readAll.isPending} onClick={() => readAll.mutate()}>Mark all as read</Button></PageHeader>
      <Tabs value={view} onChange={(v) => { setView(v); setPage(1) }} options={[['all', 'All'], ['unread', 'Unread']]} />
      <Card flush>
        <Load query={list}>
          {(d) => d.items.length === 0 ? <Empty>No notifications.</Empty> : (
            <>
              <ul className="divide-y divide-line">
                {d.items.map((n) => (
                  <li key={n.id}>
                    <button type="button" onClick={() => open.mutate(n)} className={clsx('flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-page', !n.read_at && 'bg-rose/50')}>
                      <span className={clsx('mt-1.5 size-2 shrink-0 rounded-full', n.read_at ? 'bg-transparent' : 'bg-brand')} aria-label={n.read_at ? undefined : 'Unread'} />
                      <span className="min-w-0 flex-1">
                        <span className={clsx('flex flex-wrap items-center gap-2', !n.read_at && 'font-semibold')}>{n.title}{n.severity === 'urgent' ? <Badge tone="bad">Urgent</Badge> : n.severity === 'warning' && <Badge tone="warn">Attention</Badge>}</span>
                        <span className="block text-muted">{n.body}</span>
                      </span>
                      <span className="shrink-0 text-xs text-muted">{dateTime(n.created_at)}</span>
                    </button>
                  </li>
                ))}
              </ul>
              <Pager page={d.page} size={d.page_size} total={d.total} onChange={setPage} />
            </>
          )}
        </Load>
      </Card>
    </>
  )
}

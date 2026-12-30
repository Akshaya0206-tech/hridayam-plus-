import clsx from 'clsx'
import { CloudOff, RefreshCw, Wifi } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { useOnline, useQueue } from '../hooks'
import { connection } from '../services/api'
import { discard, lastSync, syncNow } from '../services/sync'
import { dateTime } from '../utils/format'
import { toast } from './toast'
import { Alert, Badge, Button, Confirm, Dialog, Empty } from './ui'

/** Connection indicator, pending queue and manual sync. Always visible in the header. */
export function SyncStatus() {
  const { t } = useTranslation()
  const online = useOnline()
  const items = useQueue()
  const client = useQueryClient()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState<string | null>(null)
  const pending = items.filter((i) => i.status === 'pending').length
  const problems = items.length - pending

  async function sync() {
    setBusy(true)
    try {
      const results = await syncNow()
      const saved = results.filter((r) => r.status === 'applied' || r.status === 'duplicate').length
      if (saved) toast.success(`${saved} offline ${saved === 1 ? 'record' : 'records'} saved to the server`)
      if (results.length > saved) toast.error(`${results.length - saved} offline record(s) need your attention`)
      if (results.length) await client.invalidateQueries()
    } catch (e) {
      toast.error(e)
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    if (online && pending) void sync()
    // Runs when the connection returns or the queue first loads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online, pending > 0])

  const Icon = online ? Wifi : CloudOff
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={clsx('flex min-h-9 items-center max-md:min-h-11 gap-1.5 rounded-md border px-2.5 text-xs font-medium', online ? 'border-line hover:bg-page' : 'border-warn/50 bg-warn-soft text-warn-ink')}>
        <Icon className={clsx('size-4', online && 'text-good')} aria-hidden />{t(online ? 'Online' : 'Offline')}
        {items.length > 0 && <span className={clsx('rounded-md px-1.5 text-white', problems ? 'bg-bad' : 'bg-warn-ink')}>{items.length}</span>}
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t('Waiting to sync')} wide>
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-muted">{t('Last synchronised')}: {lastSync() ? dateTime(lastSync()) : 'never'}</span>
            <Button size="sm" icon={RefreshCw} busy={busy} disabled={!online || !pending} onClick={() => void sync()}>{t('Sync now')}</Button>
          </div>
          {items.length === 0 ? <Empty>Everything is saved on the server.</Empty> : (
            <ul className="divide-y divide-line rounded-md border border-line">
              {items.map((i) => (
                <li key={i.client_ref} className="flex items-start justify-between gap-3 px-3 py-2.5">
                  <div>
                    <div className="font-medium">{i.label}</div>
                    <div className="text-xs text-muted">Recorded {dateTime(i.recorded_at)}</div>
                    {i.message && <div className="mt-1 text-xs text-bad">{i.message}</div>}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Badge tone={i.status === 'pending' ? 'warn' : 'bad'}>{i.status === 'pending' ? 'Pending' : i.status === 'conflict' ? 'Conflict' : 'Not accepted'}</Badge>
                    <Button size="sm" variant="ghost" onClick={() => setRemoving(i.client_ref)}>Remove</Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <label className="choice"><input type="checkbox" checked={connection.forced()} onChange={(e) => connection.force(e.target.checked)} />Work offline (demonstration switch)</label>
          <Alert tone="neutral">Offline records are kept in this browser without encryption. Use synthetic data only. Bookings are confirmed only by the server.</Alert>
        </div>
      </Dialog>
      <Confirm open={!!removing} onClose={() => setRemoving(null)} title="Remove this record?" action="Remove record" onConfirm={() => { void discard(removing!); setRemoving(null) }}>It has not been saved on the server. Removing it deletes it from this device for good.</Confirm>
    </>
  )
}

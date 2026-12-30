import { api, connection } from './api'
import { getSession } from './session'
import { queue, type QueueItem, type QueueKind } from './store'

const LAST_KEY = 'hp.lastSync'
export const lastSync = () => localStorage.getItem(LAST_KEY)
const changed = () => window.dispatchEvent(new Event('hp-queue'))

export async function enqueue(kind: QueueKind, label: string, payload: Record<string, unknown>): Promise<QueueItem> {
  const user = getSession()?.user
  if (!user) throw new Error('Not signed in')
  const item: QueueItem = { client_ref: crypto.randomUUID(), userId: user.id, kind, label, payload, recorded_at: localTime(), status: 'pending' }
  await queue.add(item)
  changed()
  return item
}

function localTime() {
  const d = new Date()
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 19)
}

interface Outcome { client_ref: string; status: 'applied' | 'duplicate' | 'conflict' | 'rejected'; message: string | null }
let running: Promise<Outcome[]> | null = null

/** Sends pending actions. Safe to repeat: the server recognises client_ref and never applies an action twice. */
export function syncNow(): Promise<Outcome[]> {
  running ??= run().finally(() => {
    running = null
    changed()
  })
  return running
}

async function run(): Promise<Outcome[]> {
  const user = getSession()?.user
  if (!user || !connection.online()) return []
  const pending = (await queue.forUser(user.id)).filter((i) => i.status === 'pending').slice(0, 50)
  if (!pending.length) return []
  const { items } = await api.post<{ items: Outcome[] }>('/sync/batch', {
    items: pending.map(({ client_ref, kind, payload, recorded_at }) => ({ client_ref, kind, payload, recorded_at })),
  })
  for (const result of items) {
    const item = pending.find((p) => p.client_ref === result.client_ref)
    if (!item) continue
    if (result.status === 'applied' || result.status === 'duplicate') await queue.remove(item.client_ref)
    else await queue.put({ ...item, status: result.status, message: result.message ?? undefined })
  }
  localStorage.setItem(LAST_KEY, new Date().toISOString())
  return items
}

export async function discard(ref: string) {
  await queue.remove(ref)
  changed()
}

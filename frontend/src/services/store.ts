import { openDB, type DBSchema } from 'idb'

/**
 * Browser storage for the offline demonstration. It holds synthetic data only and is
 * NOT encrypted. A clinical deployment needs managed devices and encrypted storage.
 */
export type QueueKind = 'screening_draft' | 'follow_up_action' | 'booking_request'
export interface QueueItem {
  client_ref: string; userId: string; kind: QueueKind; label: string; payload: Record<string, unknown>
  recorded_at: string; status: 'pending' | 'conflict' | 'rejected'; message?: string
}
interface Schema extends DBSchema {
  queue: { key: string; value: QueueItem; indexes: { user: string } }
  responses: { key: string; value: { key: string; userId: string; body: unknown; savedAt: string } }
}

const db = () =>
  openDB<Schema>('hridayam-pulse-demo', 1, {
    upgrade(d) {
      d.createObjectStore('queue', { keyPath: 'client_ref' }).createIndex('user', 'userId')
      d.createObjectStore('responses', { keyPath: 'key' })
    },
  })

export const queue = {
  add: async (item: QueueItem) => void (await (await db()).add('queue', item)),
  put: async (item: QueueItem) => void (await (await db()).put('queue', item)),
  remove: async (ref: string) => (await db()).delete('queue', ref),
  forUser: async (userId: string) =>
    (await (await db()).getAllFromIndex('queue', 'user', userId)).sort((a, b) => a.recorded_at.localeCompare(b.recorded_at)),
}

export const responses = {
  save: async (userId: string, path: string, body: unknown) =>
    void (await (await db()).put('responses', { key: `${userId}|${path}`, userId, body, savedAt: new Date().toISOString() })),
  load: async (userId: string, path: string) => (await (await db()).get('responses', `${userId}|${path}`))?.body,
  clear: async () => (await db()).clear('responses'),
}

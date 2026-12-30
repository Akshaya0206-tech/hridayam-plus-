import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const memory = () => {
  const data = new Map<string, string>()
  return { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) }
}
vi.stubGlobal('sessionStorage', memory())
vi.stubGlobal('localStorage', memory())
vi.stubGlobal('window', new EventTarget())
vi.stubGlobal('navigator', { onLine: true })

const { api, connection, query, isOffline } = await import('../src/services/api')
const { setSession, getSession } = await import('../src/services/session')
const { queue } = await import('../src/services/store')
const { discard, enqueue, syncNow } = await import('../src/services/sync')

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const signIn = (id: string) => setSession({ token: 't', expiresAt: '2099-01-01T00:00:00Z', user: { id } as never })
const server = vi.fn<typeof fetch>()
vi.stubGlobal('fetch', server)
const sent = (call = 0) => JSON.parse(String(server.mock.calls[call][1]!.body)).items

beforeEach(async () => {
  for (const id of ['asha-1', 'asha-2']) for (const i of await queue.forUser(id)) await queue.remove(i.client_ref)
  server.mockReset()
  connection.force(false)
  signIn('asha-1')
})

describe('offline queue', () => {
  it('keeps actions while offline and sends nothing', async () => {
    connection.force(true)
    await enqueue('follow_up_action', 'Lakshmi', { action: 'contacted' })
    expect(await syncNow()).toEqual([])
    expect(server).not.toHaveBeenCalled()
    expect(await queue.forUser('asha-1')).toHaveLength(1)
  })

  it.each(['applied', 'duplicate'])('removes an action the server reports as %s', async (status) => {
    const { client_ref } = await enqueue('follow_up_action', 'Lakshmi', {})
    server.mockResolvedValue(reply({ items: [{ client_ref, status, message: null }] }))
    await syncNow()
    expect(await queue.forUser('asha-1')).toEqual([])
  })

  it('keeps the same reference when a send is lost, so the server can ignore repeats', async () => {
    const { client_ref } = await enqueue('follow_up_action', 'Lakshmi', {})
    server.mockRejectedValueOnce(new TypeError('network'))
    await expect(syncNow()).rejects.toSatisfy(isOffline)
    server.mockResolvedValue(reply({ items: [{ client_ref, status: 'duplicate', message: null }] }))
    await syncNow()
    expect(sent(0)[0].client_ref).toBe(client_ref)
    expect(sent(1)[0].client_ref).toBe(client_ref)
  })

  it('sends once when two syncs start together', async () => {
    const { client_ref } = await enqueue('follow_up_action', 'Lakshmi', {})
    server.mockResolvedValue(reply({ items: [{ client_ref, status: 'applied', message: null }] }))
    await Promise.all([syncNow(), syncNow()])
    expect(server).toHaveBeenCalledTimes(1)
  })

  it('shows conflicts and does not resend them until discarded', async () => {
    const { client_ref } = await enqueue('screening_draft', 'Draft', {})
    server.mockResolvedValue(reply({ items: [{ client_ref, status: 'conflict', message: 'Changed on the server' }] }))
    await syncNow()
    expect((await queue.forUser('asha-1'))[0]).toMatchObject({ status: 'conflict', message: 'Changed on the server' })
    await syncNow()
    expect(server).toHaveBeenCalledTimes(1)
    await discard(client_ref)
    expect(await queue.forUser('asha-1')).toEqual([])
  })

  it("never sends another user's actions from a shared device", async () => {
    await enqueue('follow_up_action', 'Private', {})
    signIn('asha-2')
    await syncNow()
    expect(server).not.toHaveBeenCalled()
    expect(await queue.forUser('asha-1')).toHaveLength(1)
  })
})

describe('api client', () => {
  it('serves saved follow-ups offline, only to the user who loaded them', async () => {
    server.mockResolvedValue(reply({ items: ['mine'] }))
    await api.get('/follow-ups')
    await new Promise((r) => setTimeout(r, 20))
    connection.force(true)
    expect(await api.get('/follow-ups')).toEqual({ items: ['mine'] })
    signIn('asha-2')
    await expect(api.get('/follow-ups')).rejects.toSatisfy(isOffline)
  })

  it('signs out when the session is rejected', async () => {
    server.mockResolvedValue(reply({ error: { code: 'expired', message: 'Session expired' } }, 401))
    await expect(api.get('/patients')).rejects.toThrow('Session expired')
    expect(getSession()).toBeNull()
  })

  it('leaves empty values out of query strings', () => {
    expect(query({ a: '', b: null, c: 0, d: ['x', 'y'] })).toBe('?c=0&d=x&d=y')
    expect(query({})).toBe('')
  })
})

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { useLocation } from 'react-router-dom'
import { toast } from '../components/toast'
import { api, connection } from '../services/api'
import { getSession, subscribe } from '../services/session'
import { queue, type QueueItem } from '../services/store'
import type { ClinicalRules } from '../types'

/**
 * GET with caching. The path is the cache key.
 * `keep` shows the old list while the next page loads. Never use it for a single
 * patient's record: one patient's data must not appear under another's heading.
 */
export const useGet = <T,>(path: string, { keep, ...options }: { enabled?: boolean; refetchInterval?: number; keep?: boolean } = {}) =>
  useQuery({ queryKey: [path], queryFn: () => api.get<T>(path), placeholderData: keep ? keepPreviousData : undefined, ...options })

/** Runs a change, then refreshes every screen that is showing server data. */
export function useAction<V = void, R = unknown>(run: (input: V) => Promise<R>, options: { success?: string; onSuccess?: (result: R) => void; quiet?: boolean } = {}) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: run,
    onSuccess: async (result) => {
      if (options.success) toast.success(options.success)
      options.onSuccess?.(result)
      await client.invalidateQueries()
    },
    onError: (e) => { if (!options.quiet) toast.error(e) },
  })
}

export const useSession = () => useSyncExternalStore(subscribe, getSession)
export const useRules = () => useQuery({ queryKey: ['/config/clinical-rules'], queryFn: () => api.get<ClinicalRules>('/config/clinical-rules'), staleTime: Infinity })

export function useOnline() {
  return useSyncExternalStore((l) => {
    const events = ['online', 'offline', 'hp-connection']
    events.forEach((e) => window.addEventListener(e, l))
    return () => events.forEach((e) => window.removeEventListener(e, l))
  }, connection.online)
}

export function useQueue() {
  const session = useSession()
  const [items, setItems] = useState<QueueItem[]>([])
  const userId = session?.user.id
  const load = useCallback(() => { if (userId) queue.forUser(userId).then(setItems, () => setItems([])) }, [userId])
  useEffect(() => {
    load()
    window.addEventListener('hp-queue', load)
    return () => window.removeEventListener('hp-queue', load)
  }, [load])
  return items
}

/** Text for a list's search box. A search from the top bar arrives in the navigation state. */
export function useSearchText() {
  const { state, key } = useLocation()
  const sent = (state as { q?: string } | null)?.q
  const [text, setText] = useState(sent ?? '')
  useEffect(() => { if (sent !== undefined) setText(sent) }, [key, sent])
  return [text, setText] as const
}

/** Search box value that settles before it is sent to the server. */
export function useDebounced<T>(value: T, ms = 300) {
  const [settled, setSettled] = useState(value)
  useEffect(() => { const id = setTimeout(() => setSettled(value), ms); return () => clearTimeout(id) }, [value, ms])
  return settled
}

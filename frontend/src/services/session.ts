import type { User } from '../types'

/** Kept in sessionStorage so closing the tab ends the session on shared PHC computers. */
const KEY = 'hp.session'
export interface Session { token: string; expiresAt: string; user: User }

let current: Session | null = read()
const listeners = new Set<() => void>()

function read(): Session | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Session | null
    return saved && new Date(saved.expiresAt) > new Date() ? saved : null
  } catch {
    return null
  }
}

export const getSession = () => current
export function setSession(next: Session | null) {
  current = next
  if (next) sessionStorage.setItem(KEY, JSON.stringify(next))
  else sessionStorage.removeItem(KEY)
  listeners.forEach((l) => l())
}
export function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

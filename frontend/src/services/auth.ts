import { setLanguage } from '../locales'
import type { User } from '../types'
import { api, connection } from './api'
import { setSession } from './session'
import { responses } from './store'

interface TokenReply { access_token: string; expires_at: string; user: User }

function start(reply: TokenReply) {
  sessionStorage.removeItem('hp.notice')
  setSession({ token: reply.access_token, expiresAt: reply.expires_at, user: reply.user })
}

export async function signIn(identifier: string, password: string, language: User['language']) {
  await finish(await api.post<TokenReply>('/auth/login', { identifier, password }), language)
}
export async function demoSignIn(email: string, language: User['language']) {
  await finish(await api.post<TokenReply>('/auth/demo-login', { email }), language)
}
async function finish(reply: TokenReply, language: User['language']) {
  start(reply)
  // The language chosen on the login page wins and is remembered on the account.
  if (reply.user.language !== language) await api.patch('/auth/me', { language }).catch(() => undefined)
}

export async function signOut() {
  await api.post('/auth/logout').catch(() => undefined)
  await responses.clear().catch(() => undefined)
  connection.force(false)
  setSession(null)
}

export async function changeLanguage(language: User['language']) {
  setLanguage(language)
  await api.patch('/auth/me', { language }).catch(() => undefined)
}

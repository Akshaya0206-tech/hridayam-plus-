import { getSession, setSession } from './session'
import { responses } from './store'

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message)
  }
}
export const isOffline = (e: unknown) => e instanceof ApiError && e.code === 'offline'

const BASE = '/api/v1'
const FORCE_KEY = 'hp.forceOffline'
/** Lets presenters show the offline workflow without unplugging the network. */
export const connection = {
  forced: () => sessionStorage.getItem(FORCE_KEY) === '1',
  force(on: boolean) {
    if (on) sessionStorage.setItem(FORCE_KEY, '1')
    else sessionStorage.removeItem(FORCE_KEY)
    window.dispatchEvent(new Event('hp-connection'))
  },
  online: () => navigator.onLine && !connection.forced(),
}

/** Read-only screens that stay available offline in the demo. */
const OFFLINE_READS = /^\/(follow-ups|config\/clinical-rules)/

type Body = Record<string, unknown> | unknown[] | FormData | undefined

async function send(method: string, path: string, body?: Body): Promise<Response> {
  const offline = () => new ApiError(0, 'offline', 'No connection to the server. Check the network and try again.')
  if (!connection.online()) throw offline()
  const headers: Record<string, string> = {}
  const session = getSession()
  if (session) headers.Authorization = `Bearer ${session.token}`
  if (body && !(body instanceof FormData)) headers['Content-Type'] = 'application/json'
  let response: Response
  try {
    response = await fetch(BASE + path, { method, headers, body: body instanceof FormData ? body : body && JSON.stringify(body) })
  } catch {
    throw offline()
  }
  if (response.ok) return response
  const problem = await response.json().catch(() => null)
  if (!problem?.error && response.status >= 500) throw new ApiError(response.status, 'server', 'The server is not responding. Please try again.')
  const error = new ApiError(response.status, problem?.error?.code ?? 'error', problem?.error?.message ?? 'Something went wrong.', problem?.error?.details)
  if (response.status === 401 && session) {
    sessionStorage.setItem('hp.notice', error.message)
    setSession(null)
  }
  throw error
}

async function get<T>(path: string): Promise<T> {
  const userId = getSession()?.user.id
  const keep = userId && OFFLINE_READS.test(path)
  try {
    const body = (await (await send('GET', path)).json()) as T
    if (keep) void responses.save(userId, path, body).catch(() => undefined)
    return body
  } catch (e) {
    const saved = keep && isOffline(e) ? await responses.load(userId, path).catch(() => undefined) : undefined
    if (saved) return saved as T
    throw e
  }
}

const json = async <T,>(r: Promise<Response>) => (await r).json() as Promise<T>

export const api = {
  get,
  post: <T,>(path: string, body?: Body) => json<T>(send('POST', path, body)),
  put: <T,>(path: string, body: Body) => json<T>(send('PUT', path, body)),
  patch: <T,>(path: string, body: Body) => json<T>(send('PATCH', path, body)),
  delete: <T,>(path: string) => json<T>(send('DELETE', path)),
  upload: <T,>(path: string, file: File, fields: Record<string, string> = {}) => {
    const form = new FormData()
    form.append('file', file)
    Object.entries(fields).forEach(([k, v]) => form.append(k, v))
    return json<T>(send('POST', path, form))
  },
  async download(path: string, name: string) {
    const url = URL.createObjectURL(await (await send('GET', path)).blob())
    const link = document.createElement('a')
    link.href = url
    link.download = name
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  },
}

/** Builds a query string, leaving out empty values. */
export function query(params: Record<string, string | number | boolean | string[] | undefined | null>) {
  const q = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (Array.isArray(value)) value.forEach((v) => q.append(key, v))
    else if (value !== undefined && value !== null && value !== '') q.set(key, String(value))
  }
  const text = q.toString()
  return text ? `?${text}` : ''
}

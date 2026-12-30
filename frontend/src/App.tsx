import { Suspense, useEffect } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Loading } from './components/ui'
import { useSession } from './hooks'
import { ROLE_APP, ROLE_HOME } from './layouts/roles'
import { LoginPage } from './pages/auth/LoginPage'
import { setSession } from './services/session'

export function App() {
  const session = useSession()
  const client = useQueryClient()
  const userId = session?.user.id

  // Never let one user's cached records show for the next person on this computer.
  useEffect(() => () => client.clear(), [client, userId])

  // End the session on time even if the page is left open.
  useEffect(() => {
    if (!session) return
    const id = setTimeout(() => {
      sessionStorage.setItem('hp.notice', 'Your session has expired. Please sign in again.')
      setSession(null)
    }, Math.max(0, new Date(session.expiresAt).getTime() - Date.now()))
    return () => clearTimeout(id)
  }, [session])

  if (!session) {
    return (
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    )
  }
  const home = ROLE_HOME[session.user.role]
  const RoleApp = ROLE_APP[session.user.role]
  return (
    <Suspense fallback={<Loading />}>
      <Routes>
        <Route path={`${home}/*`} element={<RoleApp />} />
        <Route path="*" element={<Navigate to={home} replace />} />
      </Routes>
    </Suspense>
  )
}

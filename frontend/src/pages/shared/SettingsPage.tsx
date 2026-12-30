import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { LogOut } from 'lucide-react'
import { Button, Card, Facts, Field, Load, PageHeader, Table, Badge } from '../../components/ui'
import { useAction, useGet, useSession } from '../../hooks'
import { LANGUAGES } from '../../locales'
import { api } from '../../services/api'
import { changeLanguage, signOut } from '../../services/auth'
import type { Language, List } from '../../types'
import { dateTime, title } from '../../utils/format'

interface SyncRow { id: string; kind: string; status: string; message: string | null; created_at: string }

export function SettingsPage({ children, heading = 'Settings' }: { children?: ReactNode; heading?: string }) {
  const { t, i18n } = useTranslation()
  const { user } = useSession()!
  const records = useGet<List<SyncRow>>('/sync/records')
  return (
    <>
      <PageHeader title={t(heading)} />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card title={t('Your account')}>
          <Facts items={[['Name', user.name], ['Role', user.role_name], ['Email', user.email], ['Staff ID', user.staff_id], ['Facility', user.facilities.map((f) => f.name).join(', ') || 'All facilities']]} />
          <p className="mt-3 text-xs text-muted">Role and facility are set by the Programme Officer.</p>
          <div className="mt-4"><Button variant="secondary" icon={LogOut} onClick={() => void signOut()}>{t('Sign out')}</Button></div>
        </Card>
        <Card title={t('Language')}>
          <Field label={t('Language')} hint="Emergency instructions stay in English until translations are clinically reviewed.">
            <select className="control" value={i18n.language} onChange={(e) => void changeLanguage(e.target.value as Language)}>{LANGUAGES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select>
          </Field>
        </Card>
        <PasswordCard />
        <Card title="Offline records received by the server" flush>
          <Load query={records}>{(d) => (
            <Table rows={d.items.slice(0, 10)} rowKey={(r) => r.id} empty="No offline records yet." columns={[
              { head: 'Received', cell: (r) => dateTime(r.created_at) }, { head: 'Type', cell: (r) => title(r.kind) },
              { head: 'Result', cell: (r) => <><Badge tone={r.status === 'applied' ? 'good' : 'warn'}>{title(r.status)}</Badge>{r.message && <div className="mt-1 text-xs text-muted">{r.message}</div>}</> },
            ]} />)}</Load>
        </Card>
        {children}
      </div>
    </>
  )
}

function PasswordCard() {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const save = useAction(() => api.post('/auth/me/password', { current_password: current, new_password: next }), { success: 'Password changed', onSuccess: () => { setCurrent(''); setNext('') } })
  return (
    <Card title="Change password">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
        <Field label="Current password"><input type="password" className="control" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} /></Field>
        <Field label="New password" hint="At least 10 characters. Demo account passwords cannot be changed."><input type="password" className="control" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></Field>
        <Button type="submit" variant="secondary" busy={save.isPending} disabled={!current || next.length < 10}>Change password</Button>
      </form>
    </Card>
  )
}

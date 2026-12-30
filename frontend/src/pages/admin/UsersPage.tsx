import { zodResolver } from '@hookform/resolvers/zod'
import { UserPlus } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { Badge, Button, Card, Confirm, Dialog, Field, Load, Menu, PageHeader, Pager, Table } from '../../components/ui'
import { useAction, useDebounced, useGet, useSession } from '../../hooks'
import { api, query } from '../../services/api'
import type { Facility, List, Page, Role, User } from '../../types'
import { dateTime } from '../../utils/format'
import { SearchBox } from '../shared/RecordPages'

interface RoleRow { code: Role; name: string; facility_types: string[] }

export function UsersPage() {
  const { t } = useTranslation()
  const { user: me } = useSession()!
  const [text, setText] = useState('')
  const [role, setRole] = useState('')
  const [page, setPage] = useState(1)
  const q = useDebounced(text)
  const roles = useGet<List<RoleRow>>('/roles')
  const list = useGet<Page<User>>(`/users${query({ q, role, page, page_size: 15 })}`, { keep: true })
  const [edit, setEdit] = useState<User | 'new' | null>(null)
  const [stopping, setStopping] = useState<User | null>(null)
  const toggle = useAction((u: User) => api.patch(`/users/${u.id}`, { is_active: !u.is_active }), { success: 'Account updated', onSuccess: () => setStopping(null) })
  return (
    <>
      <PageHeader title={t('User Management')} note="Staff cannot choose or change their own role."><Button icon={UserPlus} onClick={() => setEdit('new')}>Add staff account</Button></PageHeader>
      <Card flush>
        <div className="flex flex-wrap gap-3 border-b border-line p-3">
          <SearchBox value={text} placeholder="Search by name, email or staff ID" onChange={(v) => { setText(v); setPage(1) }} />
          <select className="control w-auto!" aria-label="Role" value={role} onChange={(e) => { setRole(e.target.value); setPage(1) }}><option value="">All roles</option>{roles.data?.items.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}</select>
        </div>
        <Load query={list}>{(d) => <><Table rows={d.items} rowKey={(u) => u.id} empty="No matching accounts." columns={[
          { head: 'Name', cell: (u) => <>{u.name}<div className="text-xs text-muted">{u.email}</div></> }, { head: 'Staff ID', cell: (u) => u.staff_id }, { head: 'Role', cell: (u) => u.role_name },
          { head: 'Facility', cell: (u) => u.facilities.map((f) => f.name).join(', ') || 'All' }, { head: 'Last sign in', cell: (u) => dateTime(u.last_login_at) },
          { head: 'Status', cell: (u) => <Badge tone={u.is_active ? 'good' : 'neutral'}>{u.is_active ? 'Active' : 'Inactive'}</Badge> },
          { head: '', align: 'right', cell: (u) => <span className="inline-flex gap-1"><Button size="sm" variant="secondary" onClick={() => setEdit(u)}>Edit</Button><Menu label={`More actions for ${u.name}`} items={[{ label: u.is_active ? 'Deactivate' : 'Activate', disabled: u.id === me.id, danger: u.is_active, onSelect: () => (u.is_active ? setStopping(u) : toggle.mutate(u)) }]} /></span> },
        ]} /><Pager page={d.page} size={d.page_size} total={d.total} onChange={setPage} /></>}</Load>
      </Card>
      <Confirm open={!!stopping} onClose={() => setStopping(null)} title="Deactivate this account?" action="Deactivate" busy={toggle.isPending} onConfirm={() => toggle.mutate(stopping!)}>{stopping?.name} will not be able to sign in. You can activate the account again later.</Confirm>
      {edit && roles.data && <UserDialog user={edit === 'new' ? undefined : edit} roles={roles.data.items} onClose={() => setEdit(null)} />}
    </>
  )
}

const schema = (isNew: boolean) => z.object({
  name: z.string().trim().min(2, 'Enter a name'), phone: z.string().trim().regex(/^([6-9]\d{9})?$/, 'Enter a 10-digit mobile number'),
  email: isNew ? z.email('Enter a valid email') : z.string(), staff_id: isNew ? z.string().trim().regex(/^[A-Za-z0-9-]{3,30}$/, 'Use letters, numbers or hyphens') : z.string(),
  role: z.string().min(1, 'Select a role'), password: isNew ? z.string().min(10, 'Use at least 10 characters') : z.string(), facility_id: z.string(),
})
type Values = z.infer<ReturnType<typeof schema>>

function UserDialog({ user, roles, onClose }: { user?: User; roles: RoleRow[]; onClose: () => void }) {
  const facilities = useGet<List<Facility>>('/facilities')
  const { register, handleSubmit, watch, setError, setValue, formState: { errors } } = useForm<Values>({ resolver: zodResolver(schema(!user)), defaultValues: { name: user?.name ?? '', phone: user?.phone ?? '', email: user?.email ?? '', staff_id: user?.staff_id ?? '', role: user?.role ?? '', password: '', facility_id: user?.facilities[0]?.id ?? '' } })
  const types = roles.find((r) => r.code === watch('role'))?.facility_types ?? []
  const save = useAction((v: Values) => {
    const common = { name: v.name, phone: v.phone || null, facility_ids: types.length ? [v.facility_id] : [] }
    return user ? api.patch(`/users/${user.id}`, common) : api.post('/users', { ...common, email: v.email, staff_id: v.staff_id, role: v.role, password: v.password })
  }, { success: user ? 'Account updated' : 'Account created', onSuccess: onClose })
  return (
    <Dialog open onClose={onClose} title={user ? `Edit ${user.name}` : 'Add staff account'} wide>
      {facilities.data && (
        <form className="space-y-4" noValidate onSubmit={handleSubmit((v) => (types.length && !v.facility_id ? setError('facility_id', { message: 'Select a facility' }) : save.mutate(v)))}>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name" required error={errors.name?.message}><input className="control" autoComplete="off" {...register('name')} /></Field>
            <Field label="Mobile number" error={errors.phone?.message}><input className="control" inputMode="numeric" autoComplete="off" {...register('phone')} /></Field>
            <Field label="Email" required error={errors.email?.message}><input className="control" disabled={!!user} autoComplete="off" {...register('email')} /></Field>
            <Field label="Staff ID" required error={errors.staff_id?.message}><input className="control" disabled={!!user} autoComplete="off" {...register('staff_id')} /></Field>
            <Field label="Role" required error={errors.role?.message} hint={user ? 'To change a role, deactivate this account and create a new one.' : undefined}><select className="control" disabled={!!user} {...register('role', { onChange: () => setValue('facility_id', '') })}><option value="">Select</option>{roles.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}</select></Field>
            {types.length > 0 && <Field label="Facility" required error={errors.facility_id?.message}><select className="control" {...register('facility_id')}><option value="">Select</option>{facilities.data.items.filter((f) => types.includes(f.type)).map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></Field>}
            {!user && <Field label="First password" required error={errors.password?.message}><input type="password" className="control" autoComplete="new-password" {...register('password')} /></Field>}
          </div>
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" busy={save.isPending}>Save</Button></div>
        </form>
      )}
    </Dialog>
  )
}

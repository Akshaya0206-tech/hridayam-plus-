import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Card, Load, PageHeader, Pager, Table } from '../../components/ui'
import { useDebounced, useGet } from '../../hooks'
import { query } from '../../services/api'
import type { Page } from '../../types'
import { dateTime, title } from '../../utils/format'
import { SearchBox } from '../shared/RecordPages'

interface Entry { id: string; created_at: string; actor: string; role: string; action: string; entity: string; entity_id: string | null; detail: Record<string, unknown> | null }
const ROLES = [['nurse', 'Nurse'], ['medical_officer', 'Medical Officer'], ['echo_doctor', 'Echo doctor'], ['asha', 'ASHA worker'], ['programme_officer', 'Programme Officer'], ['system', 'System']]

export function AuditLogs() {
  const { t } = useTranslation()
  const [text, setText] = useState('')
  const [role, setRole] = useState('')
  const [page, setPage] = useState(1)
  const action = useDebounced(text)
  const list = useGet<Page<Entry>>(`/audit-logs${query({ action, role, page, page_size: 25 })}`, { keep: true })
  return (
    <>
      <PageHeader title={t('Audit Logs')} note="Entries can be added but never changed or deleted. Patient names are not stored here." />
      <Card flush>
        <div className="flex flex-wrap gap-3 border-b border-line p-3">
          <SearchBox value={text} placeholder="Search actions, for example referral" onChange={(v) => { setText(v); setPage(1) }} />
          <select className="control w-auto!" aria-label="Role" value={role} onChange={(e) => { setRole(e.target.value); setPage(1) }}><option value="">All roles</option>{ROLES.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select>
        </div>
        <Load query={list}>{(d) => <><Table rows={d.items} rowKey={(e) => e.id} empty="No matching entries." columns={[
          { head: 'Time', cell: (e) => <span className="whitespace-nowrap">{dateTime(e.created_at)}</span> }, { head: 'Who', cell: (e) => <>{e.actor}<div className="text-xs text-muted">{title(e.role)}</div></> },
          { head: 'Action', cell: (e) => <code className="text-xs">{e.action}</code> }, { head: 'Record', cell: (e) => <>{title(e.entity)}<div className="text-xs text-muted">{e.entity_id?.slice(0, 8)}</div></> },
          { head: 'Detail', cell: (e) => e.detail && <span className="text-xs text-muted">{Object.entries(e.detail).filter(([, v]) => v !== null).map(([k, v]) => `${title(k)}: ${String(v)}`).join('; ')}</span> },
        ]} /><Pager page={d.page} size={d.page_size} total={d.total} onChange={setPage} /></>}</Load>
      </Card>
    </>
  )
}

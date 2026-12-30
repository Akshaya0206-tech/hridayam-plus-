import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router-dom'
import { StatusBadge } from '../../components/badges'
import { Card, LinkButton, Load, PageHeader, Pager, Table } from '../../components/ui'
import { JourneyCard } from '../../features/screening/Journey'
import { useDebounced, useGet, useSearchText } from '../../hooks'
import { query } from '../../services/api'
import type { Facility, Journey, List, Page } from '../../types'
import { dateTime } from '../../utils/format'
import { SearchBox } from '../shared/RecordPages'

/** Follow any case by screening ID. The server sends no names or clinical details to this role. */
export function Journeys() {
  const { t } = useTranslation()
  const [page, setPage] = useState(1)
  const [text, setText] = useSearchText()
  const [phc, setPhc] = useState('')
  const q = useDebounced(text)
  const phcs = useGet<List<Facility>>('/facilities?type=PHC')
  const list = useGet<Page<Omit<Journey, 'events'>>>(`/journeys${query({ q, facility_id: phc, page, page_size: 15 })}`, { keep: true })
  return (
    <>
      <PageHeader title={t('Patient Journeys')} note="Shown by screening ID. Patient names and clinical details are not available to this login." />
      <Card flush>
        <div className="flex flex-wrap gap-3 border-b border-line p-3">
          <SearchBox value={text} placeholder="Search by screening ID" onChange={(v) => { setText(v); setPage(1) }} />
          <select aria-label="PHC" className="control w-auto!" value={phc} onChange={(e) => { setPhc(e.target.value); setPage(1) }}>
            <option value="">All PHCs</option>{phcs.data?.items.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </div>
        <Load query={list}>{(d) => <><Table rows={d.items} rowKey={(j) => j.id} empty="No matching screenings." columns={[
          { head: 'Screening', cell: (j) => <Link className="link whitespace-nowrap" to={j.id}>{j.code}</Link> },
          { head: 'PHC', cell: (j) => j.facility }, { head: 'Started', cell: (j) => dateTime(j.created_at) },
          { head: 'Status', cell: (j) => <StatusBadge status={j.status} label={j.status_label} /> },
        ]} /><Pager page={d.page} size={d.page_size} total={d.total} onChange={setPage} /></>}</Load>
      </Card>
    </>
  )
}

export function JourneyPage() {
  const { id } = useParams()
  const journey = useGet<Journey>(`/journeys/${id}`)
  return (
    <Load query={journey}>
      {(j) => <><PageHeader title={j.code} note={j.facility}><LinkButton variant="secondary" to="/admin/journeys">All journeys</LinkButton></PageHeader><JourneyCard journey={j} /></>}
    </Load>
  )
}

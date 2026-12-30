import { Search } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { OutcomeBadge, StatusBadge } from '../../components/badges'
import { Card, Facts, LinkButton, Load, PageHeader, Pager, Table, type Column } from '../../components/ui'
import { JourneyCard } from '../../features/screening/Journey'
import { useDebounced, useGet, useRules, useSearchText, useSession } from '../../hooks'
import { query } from '../../services/api'
import type { Journey, Page, Patient, ScreeningRow } from '../../types'
import { dateTime, title } from '../../utils/format'

export type RecordLink = (s: ScreeningRow) => string

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative w-full max-w-sm">
      <Search className="absolute top-3 left-3 size-4 text-muted" aria-hidden />
      <input type="search" className="control pl-9!" aria-label={placeholder} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}

export function screeningColumns(link: RecordLink, showAi: boolean, showDoctor = false, actions?: Record<string, string>): Column<ScreeningRow>[] {
  return [
    { head: 'Screening', cell: (s) => <Link className="link whitespace-nowrap" to={link(s)}>{s.code}</Link> },
    { head: 'Patient', cell: (s) => <><span className="font-medium">{s.patient.name ?? 'Name not recorded'}</span><div className="text-xs text-muted">{s.age} years, {title(s.patient.gender)}</div></> },
    { head: 'Started', cell: (s) => <span className="whitespace-nowrap">{dateTime(s.created_at)}</span> },
    ...(showAi ? [{ head: 'AI result (simulated)', cell: (s: ScreeningRow) => <OutcomeBadge outcome={s.ai_outcome} /> }] : []),
    ...(showDoctor ? [{ head: 'Sent to', cell: (s: ScreeningRow) => s.assigned_doctor?.name ?? 'Any doctor' }] : []),
    { head: 'Status', cell: (s) => <StatusBadge status={s.status} label={s.status_label} /> },
    ...(actions ? [{ head: 'What to do', align: 'right' as const, cell: (s: ScreeningRow) => <LinkButton size="sm" variant={s.status === 'emergency' ? 'danger' : 'primary'} to={link(s)}>{actions[s.status] ?? 'Open'}</LinkButton> }] : []),
  ]
}

/** Paged list of screenings, used by several worklists. */
export function ScreeningList({ heading, note, status, link, showAi = false, search = true, empty, outcome, oldestFirst, sentToMe, showDoctor, part, actions, filters }: {
  heading?: string; note?: string; status?: string[]; link: RecordLink; showAi?: boolean; search?: boolean; empty?: string; outcome?: string; oldestFirst?: boolean; sentToMe?: boolean; showDoctor?: boolean
  part?: 'todo' | 'waiting' | 'finished'; filters?: boolean; actions?: Record<string, string>
}) {
  const [page, setPage] = useState(1)
  const [text, setText] = useState('')
  const [only, setOnly] = useState('')
  const [oldest, setOldest] = useState(!!oldestFirst)
  const rules = useRules()
  const q = useDebounced(text)
  const list = useGet<Page<ScreeningRow>>(`/screenings${query({ status: only ? [only] : status, q, page, outcome, oldest_first: oldest, sent_to_me: sentToMe, part, page_size: 15 })}`, { keep: true, refetchInterval: 20_000 })
  return (
    <>
      {heading && <PageHeader title={heading} note={note} />}
      <Card flush>
        {(search || filters) && (
          <div className="flex flex-wrap gap-3 border-b border-line p-3">
            {search && <SearchBox value={text} placeholder="Search by name, patient ID or screening ID" onChange={(v) => { setText(v); setPage(1) }} />}
            {filters && <>
              <select aria-label="Status" className="control w-auto!" value={only} onChange={(e) => { setOnly(e.target.value); setPage(1) }}><option value="">All statuses</option>{Object.entries(rules.data?.statuses ?? {}).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
              <select aria-label="Sort" className="control w-auto!" value={oldest ? 'old' : 'new'} onChange={(e) => { setOldest(e.target.value === 'old'); setPage(1) }}><option value="new">Newest first</option><option value="old">Oldest first</option></select>
            </>}
          </div>
        )}
        <Load query={list}>{(d) => <><Table rows={d.items} rowKey={(s) => s.id} columns={screeningColumns(link, showAi, showDoctor, actions)} empty={empty} /><Pager page={d.page} size={d.page_size} total={d.total} onChange={setPage} /></>}</Load>
      </Card>
    </>
  )
}

export function PatientsPage({ link, showAi }: { link: RecordLink; showAi?: boolean }) {
  const { t } = useTranslation()
  const [page, setPage] = useState(1)
  const [text, setText] = useSearchText()
  const q = useDebounced(text)
  const list = useGet<Page<Patient & { latest_screening: ScreeningRow | null }>>(`/patients${query({ q, page, page_size: 15 })}`, { keep: true })
  return (
    <>
      <PageHeader title={t('Patient Records')} />
      <Card flush>
        <div className="border-b border-line p-3"><SearchBox value={text} placeholder="Search by name, mobile number or ID" onChange={(v) => { setText(v); setPage(1) }} /></div>
        <Load query={list}>
          {(d) => (
            <>
              <Table rows={d.items} rowKey={(p) => p.id} empty="No matching patients." columns={[
                { head: 'Patient', cell: (p) => <><Link className="link" to={p.id}>{p.name ?? 'Name not recorded'}</Link><div className="text-xs text-muted">{p.code}</div></> },
                { head: 'Age and gender', cell: (p) => `${p.age}, ${title(p.gender)}` },
                { head: 'Area', cell: (p) => p.village ?? '-' },
                { head: 'Latest screening', cell: (p) => p.latest_screening && <Link className="link" to={link(p.latest_screening)}>{p.latest_screening.code}</Link> },
                { head: 'Status', cell: (p) => p.latest_screening && <StatusBadge status={p.latest_screening.status} label={p.latest_screening.status_label} /> },
                ...(showAi ? [{ head: 'AI result (simulated)', cell: (p: { latest_screening: ScreeningRow | null }) => <OutcomeBadge outcome={p.latest_screening?.ai_outcome ?? null} /> }] : []),
              ]} />
              <Pager page={d.page} size={d.page_size} total={d.total} onChange={setPage} />
            </>
          )}
        </Load>
      </Card>
    </>
  )
}

export function PatientPage({ link, showAi = false, children }: { link: RecordLink; showAi?: boolean; children?: (p: Patient) => ReactNode }) {
  const { id } = useParams()
  const session = useSession()
  const record = useGet<Patient & { screenings: ScreeningRow[]; journeys: Journey[] }>(`/patients/${id}`)
  return (
    <Load query={record}>
      {(p) => (
        <>
          <PageHeader title={p.name ?? 'Name not recorded'} note={p.code}>{children?.(p)}</PageHeader>
          <div className="space-y-6">
            <Card title="Patient details">
              <Facts columns={3} items={[['Age and gender', `${p.age} years, ${title(p.gender)}`], ['Mobile number', p.phone], ['Name of area', p.village], ['NP-NCD number', p.np_ncd_id],
                ['Facility', session?.user.facilities.map((f) => f.name).join(', ')]]} />
            </Card>
            <Card title="Screenings" flush><Table rows={p.screenings} rowKey={(s) => s.id} columns={screeningColumns(link, showAi)} /></Card>
            {p.journeys.map((j, i) => <JourneyCard key={j.id} journey={j} open={i === 0} />)}
          </div>
        </>
      )}
    </Load>
  )
}

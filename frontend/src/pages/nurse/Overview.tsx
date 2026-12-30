import { Plus } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Alert, Card, Empty, LinkButton, Load, Metrics, PageHeader, Stat, Tabs } from '../../components/ui'
import { useGet } from '../../hooks'
import type { Allowance } from '../../types'
import { date, dateTime, today } from '../../utils/format'
import { ScreeningList } from '../shared/RecordPages'

interface Data {
  ai_enabled: boolean; ai_pause_reason: string | null; todo: number; waiting: number; started_today: number; ecg_pending: number; awaiting_review: number; to_book: number
  activity: { id: string; screening_id: string; code: string; step: string; actor: string; created_at: string }[]
}
type Part = 'todo' | 'ecg' | 'waiting'
const ACTIONS = {
  draft: 'Continue', eligible: 'Add ECG', ecg_recorded: 'Send to doctor', repeat_ecg: 'Repeat ECG', referral_approved: 'Book Echo', appointment_missed: 'Rebook Echo',
}
const EMPTY: Record<Part, string> = { todo: 'Nothing is waiting for you.', ecg: 'No ECGs are pending.', waiting: 'No patients are with the doctor.' }

export function NurseOverview() {
  const { t } = useTranslation()
  const [part, setPart] = useState<Part>('todo')
  const board = useGet<Data>('/dashboards/nurse', { refetchInterval: 20_000 })
  const places = useGet<Allowance>('/screenings/allowance').data
  const data = board.data
  const count = (n?: number) => (n === undefined ? '' : ` (${n})`)
  return (
    <>
      <PageHeader title={t('Screening overview')} note={date(today())}>
        <LinkButton to="/nurse/new" icon={Plus}>{t('New Screening')}</LinkButton>
      </PageHeader>
      {data && !data.ai_enabled && <Alert tone="warn" title="AI screening is paused at this PHC" className="mb-4">{data.ai_pause_reason} Continue recording ECGs. The doctor reviews every case.</Alert>}
      <Load query={board}>{(d) => (
        <Metrics className="mb-6">
          <Stat label="Started today" value={d.started_today} />
          <Stat label="ECGs to record or send" value={d.ecg_pending} />
          <Stat label="Awaiting doctor review" value={d.awaiting_review} />
          <Stat label="Echos to book" value={d.to_book} />
          {places && <Stat label="High-risk places left today" value={<>{places.remaining}<span className="text-sm font-normal text-muted">of {places.allowance}</span></>} note="For people without symptoms" />}
        </Metrics>
      )}</Load>
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <section className="min-w-0">
          <h2 className="mb-1 text-lg font-semibold">Today's queue</h2>
          <Tabs value={part} onChange={setPart} options={[['todo', `To do${count(data?.todo)}`], ['ecg', `Pending ECGs${count(data?.ecg_pending)}`], ['waiting', `With the doctor${count(data?.waiting)}`]]} />
          <ScreeningList key={part} part={part === 'ecg' ? undefined : part} status={part === 'ecg' ? ['eligible', 'ecg_recorded', 'repeat_ecg'] : undefined} search={false} oldestFirst={part === 'waiting'}
            showDoctor={part === 'waiting'} actions={part === 'waiting' ? undefined : ACTIONS} link={(s) => `/nurse/screenings/${s.id}`} empty={EMPTY[part]} />
        </section>
        <Card title="Recent activity" flush>
          <Load query={board}>{(d) => d.activity.length ? (
            <ul className="divide-y divide-line">{d.activity.map((e) => (
              <li key={e.id} className="px-4 py-3">
                <div>{e.step}</div>
                <div className="text-xs text-muted tabular-nums"><Link className="link" to={`/nurse/screenings/${e.screening_id}`}>{e.code}</Link>, {dateTime(e.created_at)}</div>
              </li>))}</ul>
          ) : <Empty>No activity yet.</Empty>}</Load>
        </Card>
      </div>
    </>
  )
}

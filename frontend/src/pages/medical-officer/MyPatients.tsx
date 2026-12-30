import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, LinkButton, Load, Metrics, PageHeader, Stat, Tabs } from '../../components/ui'
import { useGet } from '../../hooks'
import type { ScreeningRow } from '../../types'
import { ScreeningList } from '../shared/RecordPages'

interface Data { emergencies: number; todo: number; waiting: number; finished: number; awaiting_review: number; flagged: number; approved_referrals: number; results_returned: number }
type Part = 'todo' | 'waiting' | 'finished'
const link = (s: ScreeningRow) => `/doctor/review/${s.id}`
const ACTIONS = {
  emergency: 'Assess now', awaiting_review: 'Review ECG', referral_approved: 'Book Echo', appointment_missed: 'Rebook Echo',
  result_returned: 'See Echo result', follow_up: 'Close case',
}
const ABOUT: Record<Part, [note: string, empty: string]> = {
  todo: ['Patients who need something from you now. Oldest first.', 'Nothing to do. New patients appear here when a nurse sends them.'],
  waiting: ['Nothing to do yet. These patients are waiting for the nurse, the Echo or the ASHA worker.', 'No patients are waiting on someone else.'],
  finished: ['Cases that are closed or back in normal care.', 'No finished cases yet.'],
}

export function MyPatients() {
  const { t } = useTranslation()
  const [part, setPart] = useState<Part>('todo')
  const [everyone, setEveryone] = useState(false)
  const board = useGet<Data>(`/dashboards/doctor?everyone=${everyone}`, { refetchInterval: 15_000, keep: true })
  const data = board.data
  const count = (n?: number) => (n === undefined ? '' : ` (${n})`)
  return (
    <>
      <PageHeader title={t('Clinical overview')} note={everyone ? 'Every patient at this PHC.' : 'Patients sent to you.'}>
        <select aria-label="Whose patients" className="control w-auto!" value={everyone ? 'all' : 'mine'} onChange={(e) => setEveryone(e.target.value === 'all')}>
          <option value="mine">Sent to me</option><option value="all">All doctors at this PHC</option>
        </select>
      </PageHeader>
      {!!data?.emergencies && (
        <Alert tone="bad" className="mb-4" title={data.emergencies === 1 ? '1 patient needs urgent assessment' : `${data.emergencies} patients need urgent assessment`}>
          <div className="mt-2"><LinkButton variant="danger" size="sm" to="/doctor/emergencies">Open emergency alerts</LinkButton></div>
        </Alert>
      )}
      <Load query={board}>{(d) => (
        <Metrics className="mb-6">
          <Stat label="Awaiting review" value={d.awaiting_review} />
          <Stat label="AI-flagged, to review" value={d.flagged} note="Simulated results" />
          <Stat label="Approved referrals" value={d.approved_referrals} to="/doctor/referrals" />
          <Stat label="Echo results to act on" value={d.results_returned} />
          <Stat label="Emergency alerts" value={d.emergencies} tone={d.emergencies ? 'bad' : undefined} to="/doctor/emergencies" />
        </Metrics>
      )}</Load>
      <h2 className="mb-1 text-lg font-semibold">Patient review queue</h2>
      <Tabs value={part} onChange={setPart} options={[['todo', `To do${count(data?.todo)}`], ['waiting', `Waiting${count(data?.waiting)}`], ['finished', `Finished${count(data?.finished)}`]]} />
      <p className="-mt-1 mb-3 text-muted">{ABOUT[part][0]}</p>
      <ScreeningList key={`${part}${everyone}`} part={part} sentToMe={!everyone} showDoctor={everyone} actions={part === 'todo' ? ACTIONS : undefined}
        showAi={part === 'todo'} oldestFirst={part === 'todo'} search={part === 'finished'} link={link} empty={ABOUT[part][1]} />
    </>
  )
}

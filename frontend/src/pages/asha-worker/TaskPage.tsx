import { BellRing, Bus, CalendarClock, CheckCircle2, Megaphone, PhoneCall, PhoneOff, UserX, type LucideIcon } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from '../../components/toast'
import { Alert, Badge, Button, Card, Dialog, Facts, Field, Load, PageHeader } from '../../components/ui'
import { CallButton } from '../../features/follow-up/TaskCard'
import { JourneyCard } from '../../features/screening/Journey'
import { useAction, useGet, useQueue } from '../../hooks'
import { LANGUAGES } from '../../locales'
import { api, isOffline } from '../../services/api'
import { enqueue } from '../../services/sync'
import type { Language, TaskDetail } from '../../types'
import { date, dateTime, TASK_KIND, time } from '../../utils/format'

const ACTIONS: [string, string, LucideIcon][] = [
  ['contacted', 'Patient contacted', PhoneCall], ['reminder_delivered', 'Reminder delivered', BellRing], ['contact_failed', 'Could not contact', PhoneOff],
  ['patient_unavailable', 'Patient unavailable', UserX], ['transport_difficulty', 'Transport problem', Bus], ['request_reschedule', 'Ask for new date', CalendarClock],
  ['escalate', 'Tell the PHC', Megaphone], ['completed', 'Follow-up complete', CheckCircle2],
]

export function TaskPage() {
  const { id } = useParams()
  const query = useGet<TaskDetail>(`/follow-ups/${id}`)
  return <Load query={query}>{(task) => <Detail key={task.id} task={task} />}</Load>
}

function Detail({ task }: { task: TaskDetail }) {
  const { t } = useTranslation()
  const [action, setAction] = useState<(typeof ACTIONS)[number] | null>(null)
  const queued = useQueue().filter((q) => q.payload.task_id === task.id)
  const actions = ACTIONS.filter(([k]) => k !== 'request_reschedule' || task.appointment?.status === 'booked' || task.kind === 'missed_echo')
  return (
    <>
      <PageHeader title={task.patient_name} note={<Badge tone={task.status === 'completed' ? 'good' : task.kind === 'missed_echo' ? 'bad' : 'info'}>{task.status === 'completed' ? t('Completed') : t(TASK_KIND[task.kind])}</Badge>} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <div className="space-y-4">
          <Card>
            <p className="mb-4 text-base font-medium">{task.instructions}</p>
            {task.phone && <div className="mb-4 flex"><CallButton phone={task.phone} name={task.patient_name} /></div>}
            <Facts items={[
              [t('Name of area'), task.village],
              ...(task.appointment ? [['Echo', `${date(task.appointment.starts_at)}, ${time(task.appointment.starts_at)}${task.appointment.status === 'missed' ? ' (missed)' : ''}`], ['Place', <>{task.appointment.facility}<br /><span className="text-muted">{task.appointment.address}</span></>]] as [string, ReactNode][] : []),
              ['PHC', task.phc], [t('Due'), date(task.due_date)],
            ]} />
            {task.appointment?.reschedule_requested && <Alert tone="info" className="mt-4">A new date was requested. Wait for the PHC or Echo centre to confirm it.</Alert>}
          </Card>
          {task.status === 'open' && (
            <Card title={t('What happened?')}>
              {queued.length > 0 && <Alert tone="warn" title={t('Waiting to sync')} className="mb-3">{queued.map((q) => q.label).join('; ')}</Alert>}
              <div className="grid grid-cols-2 gap-3">
                {actions.map((a) => {
                  const Icon = a[2]
                  return <button key={a[0]} type="button" onClick={() => setAction(a)} className={`flex min-h-20 flex-col items-center justify-center gap-2 rounded-md border p-3 text-center text-base font-medium ${a[0] === 'completed' ? 'col-span-2 border-brand bg-brand text-white hover:bg-brand-dark' : 'border-rule bg-white hover:border-brand'}`}><Icon className="size-5" strokeWidth={1.75} aria-hidden />{t(a[1])}</button>
                })}
              </div>
            </Card>
          )}
        </div>
        <div className="space-y-4">
          {task.status === 'open' && <MessagePreview task={task} />}
          {task.actions.length > 0 && (
            <Card title={t('Your updates')}><ul className="space-y-3">{[...task.actions].reverse().map((a) => <li key={a.id}><span className="font-medium">{a.label}</span>{a.offline && <> <Badge>Recorded offline</Badge></>}{a.note && <p>{a.note}</p>}<p className="text-xs text-muted">{dateTime(a.created_at)}</p></li>)}</ul></Card>
          )}
        </div>
      </div>
      <div className="mt-4"><JourneyCard journey={task.journey} /></div>
      {action && <ActionDialog task={task} action={action} nextVersion={task.version + queued.length} onClose={() => setAction(null)} />}
    </>
  )
}

function ActionDialog({ task, action: [key, label], nextVersion, onClose }: { task: TaskDetail; action: (typeof ACTIONS)[number]; nextVersion: number; onClose: () => void }) {
  const { t } = useTranslation()
  const client = useQueryClient()
  const [note, setNote] = useState('')
  const save = useAction(async () => {
    // Updates already waiting on this phone will each raise the version by one.
    const body = { action: key, note: note || null, base_version: nextVersion }
    try {
      return await api.post(`/follow-ups/${task.id}/actions`, body)
    } catch (e) {
      if (!isOffline(e)) throw e
      await enqueue('follow_up_action', `${task.patient_name}: ${label}`, { task_id: task.id, body })
      return 'queued'
    }
  }, { onSuccess: (r) => { toast.success(r === 'queued' ? 'Saved on this phone. It will be sent when you are online.' : 'Saved'); onClose(); void client.invalidateQueries() } })
  return (
    <Dialog open onClose={onClose} title={t(label)}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
        <Field label={t('Note (optional)')}><textarea className="control text-base!" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <div className="grid grid-cols-2 gap-3"><Button size="lg" variant="secondary" onClick={onClose}>{t('Cancel')}</Button><Button size="lg" type="submit" busy={save.isPending}>{t('Save')}</Button></div>
      </form>
    </Dialog>
  )
}

function MessagePreview({ task }: { task: TaskDetail }) {
  const { t } = useTranslation()
  const [language, setLanguage] = useState<Language>(task.preferred_language)
  return (
    <Card title={t('Message preview')} action={<select aria-label={t('Language')} className="control w-auto! py-1!" value={language} onChange={(e) => setLanguage(e.target.value as Language)}>{LANGUAGES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select>}>
      <p lang={language} className="rounded-md bg-subtle p-4 text-base leading-relaxed">{task.message_preview[language]}</p>
      <p className="mt-2 text-xs text-muted">Preview only. No SMS is sent. Read it to the patient, then record "{t('Reminder delivered')}".</p>
    </Card>
  )
}

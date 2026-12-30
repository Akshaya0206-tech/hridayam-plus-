import { CalendarDays, ChevronRight, MapPin, Phone } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { toast } from '../../components/toast'
import { Badge } from '../../components/ui'
import { useGet } from '../../hooks'
import type { Task } from '../../types'
import { shortDate, TASK_KIND, time, today, weekday } from '../../utils/format'

/** Opens the phone's dialler. Demo numbers are made up and could belong to a real person, so the demo never dials them. */
export function CallButton({ phone, name }: { phone: string; name: string }) {
  const { t } = useTranslation()
  const demo = useGet<{ demo_enabled: boolean }>('/meta').data?.demo_enabled !== false
  return (
    <a href={`tel:+91${phone}`} aria-label={`${t('Call')} ${name}`} onClick={(e) => { if (demo) { e.preventDefault(); toast.success('Demo number. No call is made.') } }} className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-md border border-rule bg-white px-4 text-base font-medium hover:border-edge hover:bg-page">
      <Phone className="size-4 text-brand" aria-hidden />{t('Call')} <span className="font-normal text-muted tabular-nums">{phone}</span>
    </a>
  )
}

export function TaskCard({ task, waiting }: { task: Task; waiting?: boolean }) {
  const { t } = useTranslation()
  const open = task.status === 'open'
  const late = open && task.due_date < today()
  return (
    <article className="flex flex-col rounded-md border border-line bg-white">
      <Link to={`/asha/tasks/${task.id}`} className="flex min-h-20 flex-1 items-center gap-3 rounded-md p-4 hover:bg-page">
        <span className="min-w-0 flex-1 text-base">
          <span className="block font-heading text-lg font-semibold">{task.patient_name}</span>
          <span className="mt-1 flex flex-wrap gap-x-3">
            <Badge tone={task.status === 'completed' ? 'good' : task.kind === 'missed_echo' ? 'bad' : 'info'}>{task.status === 'completed' ? t('Completed') : t(TASK_KIND[task.kind])}</Badge>
            {waiting && <Badge tone="warn">{t('Waiting to sync')}</Badge>}
          </span>
          {task.village && <span className="mt-1.5 flex items-center gap-2"><MapPin className="size-4 shrink-0 text-muted" aria-hidden />{task.village}</span>}
          {task.appointment && <span className="mt-1 flex items-center gap-2"><CalendarDays className="size-4 shrink-0 text-muted" aria-hidden />{weekday(task.appointment.starts_at)}, {time(task.appointment.starts_at)}</span>}
          {open && <span className={`mt-1.5 block text-sm ${late ? 'font-semibold text-bad' : 'text-muted'}`}>{t('Due')}: {shortDate(task.due_date)}{late && ` (${t('Late')})`}</span>}
        </span>
        <ChevronRight className="size-5 shrink-0 text-muted" aria-hidden />
      </Link>
      {open && task.phone && <div className="flex border-t border-line p-2"><CallButton phone={task.phone} name={task.patient_name} /></div>}
    </article>
  )
}

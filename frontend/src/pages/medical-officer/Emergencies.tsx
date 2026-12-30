import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'
import clsx from 'clsx'
import { Alert, Badge, Button, Card, Dialog, Empty, Field, Load, PageHeader } from '../../components/ui'
import { useAction, useGet } from '../../hooks'
import { api } from '../../services/api'
import type { Emergency, List, Patient } from '../../types'
import { dateTime } from '../../utils/format'

type Row = Emergency & { screening_id: string; screening_code: string; patient: Patient }

export function Emergencies() {
  const { t } = useTranslation()
  const [params] = useSearchParams()
  const list = useGet<List<Row>>('/emergencies', { refetchInterval: 10_000 })
  const [active, setActive] = useState<Row | null>(null)
  return (
    <>
      <PageHeader title={t('Emergency Alerts')} note="These patients are outside routine screening and are never placed in the Echo waiting queue." />
      <Load query={list}>
        {(d) => {
          const open = d.items.filter((e) => e.status === 'open')
          const done = d.items.filter((e) => e.status !== 'open')
          return (
            <div className="space-y-4">
              {!open.length && <Card><Empty>No open emergency alerts.</Empty></Card>}
              {open.map((e) => (
                <Alert key={e.id} tone="bad" className={clsx(params.get('case') === e.screening_id && 'ring-2 ring-bad')} title={`${e.patient.name ?? 'Name not recorded'}, ${e.patient.age} years (${e.screening_code})`}>
                  <p>{e.flags.join('; ')}</p>{e.notes && <p>{e.notes}</p>}
                  <p className="text-xs text-muted">Raised {dateTime(e.created_at)}</p>
                  <div className="mt-3 flex flex-wrap gap-2"><Button variant="danger" onClick={() => setActive(e)}>Record assessment</Button><Link className="inline-flex min-h-10 items-center px-3 text-brand underline" to={`/doctor/review/${e.screening_id}`}>Open record</Link></div>
                </Alert>
              ))}
              {done.length > 0 && (
                <Card title="Resolved" flush>
                  <ul className="divide-y divide-line">{done.map((e) => (
                    <li key={e.id} className="px-4 py-3"><Link className="link" to={`/doctor/review/${e.screening_id}`}>{e.screening_code}</Link> <Badge tone="good">Resolved</Badge>
                      <p>{e.flags.join('; ')}</p><p className="text-muted">{e.action_taken}</p><p className="text-xs text-muted">{dateTime(e.resolved_at)}</p></li>))}</ul>
                </Card>
              )}
            </div>
          )
        }}
      </Load>
      {active && <Resolve row={active} onClose={() => setActive(null)} />}
    </>
  )
}

export function Resolve({ row, onClose }: { row: { screening_id: string; screening_code: string }; onClose: () => void }) {
  const [outcome, setOutcome] = useState<'managed' | 'resume' | ''>('')
  const [text, setText] = useState('')
  const save = useAction(() => api.post(`/screenings/${row.screening_id}/emergency/resolve`, { outcome, action_taken: text }), { success: 'Assessment recorded', onSuccess: onClose })
  return (
    <Dialog open onClose={onClose} title={`Urgent assessment: ${row.screening_code}`}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
        <fieldset className="space-y-2"><legend className="mb-2 font-medium">Outcome</legend>
          <label className="choice"><input type="radio" name="outcome" checked={outcome === 'managed'} onChange={() => setOutcome('managed')} />Managed or transferred. End this screening.</label>
          <label className="choice"><input type="radio" name="outcome" checked={outcome === 'resume'} onChange={() => setOutcome('resume')} />Patient is stable. Continue screening.</label>
        </fieldset>
        <Field label="Action taken" required hint="At least 5 characters"><textarea className="control" rows={3} value={text} onChange={(e) => setText(e.target.value)} /></Field>
        <div className="flex justify-end"><Button type="submit" busy={save.isPending} disabled={!outcome || text.trim().length < 5}>Save assessment</Button></div>
      </form>
    </Dialog>
  )
}

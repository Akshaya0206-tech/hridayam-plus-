import { useState } from 'react'
import { Alert, Button, Card, Field } from '../../components/ui'
import { useAction, useRules } from '../../hooks'
import { api } from '../../services/api'
import type { Priority, Screening } from '../../types'

type Decision = 'approve_referral' | 'normal_pathway' | 'repeat_ecg' | 'urgent'
const OPTIONS: [Decision, string, string][] = [
  ['approve_referral', 'Approve Echo referral', 'Stable patient, needs an Echo'],
  ['normal_pathway', 'Continue normal clinical pathway', 'No Echo referral now'],
  ['repeat_ecg', 'Request repeat ECG', 'Signal or recording problem'],
  ['urgent', 'Escalate for urgent assessment', 'Patient may be unstable. Leaves the routine queue.'],
]

export function DecisionPanel({ s }: { s: Screening }) {
  const rules = useRules()
  const outcome = s.ecgs.at(-1)?.ai?.outcome ?? null
  const [decision, setDecision] = useState<Decision | null>(null)
  const [priority, setPriority] = useState<Priority>(s.suggested_priority?.priority ?? 'P2')
  const [notes, setNotes] = useState('')
  const [reason, setReason] = useState('')
  const override = (outcome === 'flagged' && decision === 'normal_pathway') || (outcome === 'not_flagged' && decision === 'approve_referral' && !s.audit_selected)
  const save = useAction(() => api.post(`/screenings/${s.id}/review`, {
    decision, notes: notes || null, override_reason: override ? reason : null, priority: decision === 'approve_referral' ? priority : null,
  }), { success: 'Decision recorded' })
  const draft = useAction(() => api.post<{ draft: string }>('/guidelines/draft-referral-note', {
    age: s.age, gender: s.patient.gender, conditions: s.history?.conditions.map((c) => c.label) ?? [], symptoms: [...(s.symptoms?.items.map((c) => c.label) ?? []), ...(s.symptoms?.other ? ['Other symptom reported'] : [])],
  }), { onSuccess: (r) => setNotes(r.draft) })

  return (
    <Card title="Doctor's decision" className="border-t-2! border-t-brand!">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
        {s.audit_selected && outcome === 'not_flagged' && <Alert tone="info" title="Selected for quality audit">This not-flagged case is in the proposed 2% audit sample. Consider an audit Echo. The decision is yours.</Alert>}
        <fieldset>
          <legend className="sr-only">Decision</legend>
          <div className="grid gap-2 @lg:grid-cols-2">
            {OPTIONS.map(([key, label, hint]) => (
              <label key={key} className="choice"><input type="radio" name="decision" checked={decision === key} onChange={() => setDecision(key)} /><span><span className="font-medium">{label}</span><span className="block text-xs text-muted">{hint}</span></span></label>
            ))}
          </div>
        </fieldset>
        {decision === 'approve_referral' && (
          <Field label="Referral priority" required hint={s.suggested_priority && `Rule-based suggestion: ${s.suggested_priority.priority} (${s.suggested_priority.reason}). Targets are for stable patients only.`}>
            <select className="control" value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
              {(['P1', 'P2', 'P3'] as const).map((p) => <option key={p} value={p}>{p}: within {rules.data?.priority_targets_days[p]} days</option>)}
            </select>
          </Field>
        )}
        {override && (
          <Alert tone="warn" title="This goes against the AI suggestion">
            <Field label="Reason for override" required hint="At least 10 characters. Saved in the record and audit log."><textarea className="control" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          </Alert>
        )}
        <div>
          <Field label="Clinical notes"><textarea className="control" rows={notes.length > 200 ? 8 : 3} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          {decision === 'approve_referral' && <Button className="mt-1" size="sm" variant="ghost" busy={draft.isPending} onClick={() => draft.mutate()}>Draft a referral note to edit</Button>}
        </div>
        <div>
          <Button type="submit" size="lg" className="w-full" variant={decision === 'urgent' ? 'danger' : 'primary'} disabled={!decision || (override && reason.trim().length < 10)} busy={save.isPending}>
            {decision === 'approve_referral' ? 'Approve referral' : decision === 'urgent' ? 'Escalate now' : 'Record decision'}
          </Button>
        </div>
      </form>
    </Card>
  )
}

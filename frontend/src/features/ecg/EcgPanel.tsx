import { Alert, Badge, Card, Facts, SimulatedTag, Tag } from '../../components/ui'
import type { AiResult, Ecg } from '../../types'
import { dateTime, OUTCOME, title } from '../../utils/format'
import { EcgViewer } from './EcgViewer'

export function AiResultNote({ ai }: { ai: AiResult }) {
  const heading = ai.outcome === 'flagged' ? 'Flagged: possible low-EF pattern' : ai.outcome === 'not_flagged' ? 'Not flagged' : ai.outcome ? OUTCOME[ai.outcome]
    : ai.status === 'paused' ? 'AI screening paused' : ai.status === 'with_doctor' ? 'Analysis complete' : 'Clinical model unavailable'
  const tone = ai.outcome === 'flagged' ? 'warn' : ai.outcome === 'cannot_read' ? 'bad' : ai.status === 'with_doctor' ? 'info' : 'neutral'
  return (
    <Alert tone={tone} title={<span className="flex flex-wrap items-center gap-2">{heading}{ai.simulated && ai.outcome && <SimulatedTag />}</span>}>
      <p>{ai.message}</p>
      {ai.model && <p className="mt-1 text-xs text-muted">Model: {ai.model.name}, version <span className="tabular-nums">{ai.model.version}</span></p>}
    </Alert>
  )
}

export function QualityBadge({ ecg }: { ecg: Pick<Ecg, 'quality_status'> }) {
  return <Badge tone={ecg.quality_status === 'good' ? 'good' : 'bad'}>{ecg.quality_status === 'good' ? 'Usable signal' : 'Poor signal'}</Badge>
}

/** The AI output on its own panel, so it is never read as part of the doctor's decision. */
export function AiPanel({ ecgs }: { ecgs: Ecg[] }) {
  const ai = ecgs.at(-1)?.ai
  if (!ai) return null
  return (
    <Card title="AI screening result" action={<Tag>Not a diagnosis</Tag>}>
      <AiResultNote ai={ai} />
      <p className="mt-3 text-xs text-muted">Computer output for the doctor to weigh. It decides nothing. A not-flagged result never rules out heart disease.</p>
    </Card>
  )
}

export function EcgPanel({ ecgs, showAi = true }: { ecgs: Ecg[]; showAi?: boolean }) {
  const ecg = ecgs.at(-1)
  if (!ecg) return null
  const issues = Object.entries(ecg.quality.lead_issues)
  return (
    <Card title={`ECG recording${ecgs.length > 1 ? ` ${ecg.sequence} of ${ecgs.length}` : ''}`} action={<QualityBadge ecg={ecg} />}>
      <div className="space-y-4">
        {showAi && ecg.ai && <AiResultNote ai={ecg.ai} />}
        <EcgViewer ecgId={ecg.id} />
        {issues.length > 0 && <Alert tone="warn" title="Signal problems">{issues.map(([lead, list]) => `${lead}: ${list.join(', ').toLowerCase()}`).join('; ')}</Alert>}
        <Facts columns={4} items={[
          ['Recorded', dateTime(ecg.created_at)], ['Duration', `${ecg.duration_seconds} seconds`], ['Sampling rate', `${ecg.sampling_rate} Hz`],
          ['Leads', `${ecg.leads.length}: ${ecg.leads.join(', ')}`], ['Device', ecg.device], ['File', ecg.file_name], ['Source', ecg.source === 'demo_fixture' ? 'Demonstration ECG' : title(ecg.source)],
        ]} />
      </div>
    </Card>
  )
}

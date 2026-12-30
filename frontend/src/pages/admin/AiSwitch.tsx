import { useState } from 'react'
import { Alert, Button, Dialog, Field } from '../../components/ui'
import { useAction } from '../../hooks'
import { api } from '../../services/api'

export function AiSwitch({ site, onClose }: { site: { id: string; name: string; ai_enabled: boolean }; onClose: () => void }) {
  const [reason, setReason] = useState('')
  const save = useAction(() => api.post(`/facilities/${site.id}/ai`, { enabled: !site.ai_enabled, reason }), { success: site.ai_enabled ? 'AI screening paused' : 'AI screening resumed', onSuccess: onClose })
  return (
    <Dialog open onClose={onClose} title={`${site.ai_enabled ? 'Pause' : 'Resume'} AI screening at ${site.name}`}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
        {site.ai_enabled && <Alert tone="info">Only the AI result stops. Nurses can still record ECGs, and doctors can still review and refer patients.</Alert>}
        <Field label="Reason" required hint="At least 5 characters. Saved in the audit log and shown to PHC staff."><textarea className="control" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        <div className="flex justify-end"><Button type="submit" variant={site.ai_enabled ? 'danger' : 'primary'} busy={save.isPending} disabled={reason.trim().length < 5}>{site.ai_enabled ? 'Pause AI screening' : 'Resume AI screening'}</Button></div>
      </form>
    </Dialog>
  )
}

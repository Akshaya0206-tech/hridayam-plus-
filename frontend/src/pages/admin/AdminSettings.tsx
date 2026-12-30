import { RotateCcw, Upload } from 'lucide-react'
import { useState } from 'react'
import { Alert, Badge, Button, Card, Dialog, Field, Load, Table } from '../../components/ui'
import { useAction, useGet } from '../../hooks'
import { api } from '../../services/api'
import { setSession } from '../../services/session'
import type { List } from '../../types'
import { SettingsPage } from '../shared/SettingsPage'

interface Doc { id: string; title: string; publisher: string; page_count: number; kind: string }
interface Integration { key: string; name: string; purpose: string; sample: unknown }

export function AdminSettings() {
  const meta = useGet<{ demo_enabled: boolean }>('/meta')
  return (
    <SettingsPage>
      <Documents />
      <Integrations />
      {meta.data?.demo_enabled && <ResetCard />}
    </SettingsPage>
  )
}

function Documents() {
  const docs = useGet<List<Doc>>('/guidelines/documents')
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<Doc | null>(null)
  const remove = useAction((d: Doc) => api.delete(`/guidelines/documents/${d.id}`), { success: 'Document removed', onSuccess: () => setRemoving(null) })
  return (
    <Card title="Guideline documents" action={<Button size="sm" icon={Upload} onClick={() => setAdding(true)}>Add guideline</Button>} flush className="lg:col-span-2">
      <Load query={docs}>{(d) => <Table rows={d.items} rowKey={(x) => x.id} columns={[
        { head: 'Document', cell: (x) => <>{x.title}<div className="text-xs text-muted">{x.publisher}</div></> }, { head: 'Pages', align: 'right', cell: (x) => x.page_count },
        { head: 'Type', cell: (x) => <Badge>{x.kind === 'application_guide' ? 'Application guide' : 'Clinical guideline'}</Badge> }, { head: '', align: 'right', cell: (x) => <Button size="sm" variant="ghost" onClick={() => setRemoving(x)}>Remove</Button> },
      ]} />}</Load>
      {adding && <AddDocument onClose={() => setAdding(false)} />}
      <Dialog open={!!removing} onClose={() => setRemoving(null)} title="Remove document"><p>Remove "{removing?.title}"? The assistant will no longer find it.</p><div className="mt-4 flex justify-end gap-2"><Button variant="secondary" onClick={() => setRemoving(null)}>Cancel</Button><Button variant="danger" busy={remove.isPending} onClick={() => remove.mutate(removing!)}>Remove</Button></div></Dialog>
    </Card>
  )
}

function AddDocument({ onClose }: { onClose: () => void }) {
  const [v, setV] = useState({ title: '', publisher: '', source_url: '' })
  const [file, setFile] = useState<File | null>(null)
  const [official, setOfficial] = useState(false)
  const save = useAction(() => api.upload('/guidelines/documents', file!, { ...v, confirm_official: String(official) }), { success: 'Guideline added', onSuccess: onClose })
  const ready = v.title.trim().length >= 3 && v.publisher.trim().length >= 2 && /^https?:\/\/\S+$/.test(v.source_url) && file && official
  return (
    <Dialog open onClose={onClose} title="Add official guideline">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
        <Field label="Title" required><input className="control" maxLength={200} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></Field>
        <Field label="Publisher" required hint="For example, the ministry or society that issued it"><input className="control" maxLength={160} value={v.publisher} onChange={(e) => setV({ ...v, publisher: e.target.value })} /></Field>
        <Field label="Source web address" required><input className="control" type="url" placeholder="https://" value={v.source_url} onChange={(e) => setV({ ...v, source_url: e.target.value })} /></Field>
        <Field label="File" required hint="PDF with selectable text, or a text file. Up to 25 MB."><input className="control" type="file" accept=".pdf,.txt" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></Field>
        <label className="choice"><input type="checkbox" checked={official} onChange={(e) => setOfficial(e.target.checked)} />I checked that this is the official published version</label>
        <div className="flex justify-end"><Button type="submit" disabled={!ready} busy={save.isPending}>Add guideline</Button></div>
      </form>
    </Dialog>
  )
}

function Integrations() {
  const query = useGet<{ notice: string; items: Integration[] }>('/integrations')
  const [open, setOpen] = useState<Integration | null>(null)
  return (
    <Card title="Government integrations" flush className="lg:col-span-2">
      <Load query={query}>{(d) => <><Alert tone="warn" className="m-3">{d.notice}</Alert><Table rows={d.items} rowKey={(i) => i.key} columns={[
        { head: 'System', cell: (i) => i.name }, { head: 'Purpose', cell: (i) => i.purpose }, { head: 'State', cell: () => <Badge>Mock, not connected</Badge> }, { head: '', align: 'right', cell: (i) => <Button size="sm" variant="ghost" onClick={() => setOpen(i)}>Sample</Button> },
      ]} /></>}</Load>
      <Dialog open={!!open} onClose={() => setOpen(null)} title={`${open?.name}: mock exchange`}><pre className="overflow-x-auto rounded-md bg-subtle p-3 text-xs">{JSON.stringify(open?.sample, null, 2)}</pre></Dialog>
    </Card>
  )
}

function ResetCard() {
  const [open, setOpen] = useState(false)
  const reset = useAction(() => api.post('/dev/reset-demo-data'), { onSuccess: () => { sessionStorage.setItem('hp.notice', 'Demo data was reset. Please sign in again.'); setSession(null) } })
  return (
    <Card title="Demo data" className="lg:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-3"><p>Delete everything and rebuild the 100 synthetic patients. Development only.</p><Button variant="danger" icon={RotateCcw} onClick={() => setOpen(true)}>Reset demo data</Button></div>
      <Dialog open={open} onClose={() => setOpen(false)} title="Reset demo data">
        <p>All changes made since the last reset will be lost, including the audit log. Everyone must sign in again. This can take up to half a minute.</p>
        <div className="mt-4 flex justify-end gap-2"><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button variant="danger" busy={reset.isPending} onClick={() => reset.mutate()}>Delete and rebuild</Button></div>
      </Dialog>
    </Card>
  )
}

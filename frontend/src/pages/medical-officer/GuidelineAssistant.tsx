import { Search } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Alert, Badge, Button, Card, Load, PageHeader } from '../../components/ui'
import { useAction, useGet } from '../../hooks'
import { api } from '../../services/api'
import type { List } from '../../types'

interface Passage { document_id: string; document: string; publisher: string; kind: string; source_url: string | null; page: number; heading: string | null; text: string }
interface Reply { found: boolean; message: string | null; passages: Passage[] }
const EXAMPLES = ['What is ejection fraction?', 'When is an override reason required?', 'What happens after a missed appointment?']

export function GuidelineAssistant() {
  const { t } = useTranslation()
  const [text, setText] = useState('')
  const docs = useGet<List<{ id: string; title: string; publisher: string; page_count: number; kind: string; source_url: string | null }>>('/guidelines/documents')
  const search = useAction((q: string) => api.post<Reply>('/guidelines/search', { query: q }), { quiet: true })
  const ask = (q: string) => { setText(q); search.mutate(q) }
  return (
    <>
      <PageHeader title={t('Guideline Assistant')} note="Finds passages in verified documents and shows the page. It does not diagnose, prescribe, read ECGs or see patient records." />
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim().length >= 3) ask(text) }}>
              <input className="control" aria-label="Question" placeholder="Ask about the workflow or a guideline term" maxLength={300} value={text} onChange={(e) => setText(e.target.value)} />
              <Button type="submit" icon={Search} busy={search.isPending} disabled={text.trim().length < 3}>{t('Search')}</Button>
            </form>
            <p className="mt-2 text-xs text-muted">Do not enter patient names, phone numbers or record numbers.</p>
            {!search.data && !search.error && <div className="mt-3 flex flex-wrap gap-2">{EXAMPLES.map((q) => <Button key={q} size="sm" variant="secondary" onClick={() => ask(q)}>{q}</Button>)}</div>}
          </Card>
          {search.error && <Alert tone="warn">{search.error.message}</Alert>}
          {search.data && !search.data.found && <Alert tone="neutral" title="Not found">{search.data.message}</Alert>}
          {search.data?.passages.map((p, i) => (
            <Card key={i} title={p.heading ?? p.document}>
              <blockquote className="border-l-2 border-brand pl-3">{p.text}</blockquote>
              <p className="mt-3 text-xs text-muted">Source: <strong>{p.document}, page {p.page}</strong>. {p.publisher}.{p.source_url && <> <a className="text-brand underline" href={p.source_url} target="_blank" rel="noreferrer">Open source</a></>}</p>
            </Card>
          ))}
        </div>
        <Card title="Available documents">
          <Load query={docs}>{(d) => (
            <ul className="space-y-3">{d.items.map((x) => <li key={x.id}><div className="font-medium">{x.title}</div><div className="text-xs text-muted">{x.publisher}, {x.page_count} pages</div><Badge>{x.kind === 'application_guide' ? 'Application guide' : 'Clinical guideline'}</Badge></li>)}</ul>)}</Load>
          <p className="mt-4 text-xs text-muted">Official guidelines appear here after a Programme Officer uploads them.</p>
        </Card>
      </div>
    </>
  )
}

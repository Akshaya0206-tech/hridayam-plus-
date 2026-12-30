import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Card, Dialog, Load, PageHeader, Pager, Table, Tabs, Button } from '../../components/ui'
import { QualityBadge } from '../../features/ecg/EcgPanel'
import { EcgViewer } from '../../features/ecg/EcgViewer'
import { useGet } from '../../hooks'
import { query } from '../../services/api'
import type { Ecg, Page } from '../../types'
import { dateTime } from '../../utils/format'
import { ScreeningList } from '../shared/RecordPages'

type Row = Ecg & { screening_id: string; screening_code: string }

export function EcgRecordings() {
  const { t } = useTranslation()
  const [view, setView] = useState<'pending' | 'all' | 'poor'>('pending')
  const [page, setPage] = useState(1)
  const [open, setOpen] = useState<Row | null>(null)
  const list = useGet<Page<Row>>(`/ecg/recordings${query({ page, page_size: 15, quality: view === 'poor' ? 'poor' : undefined })}`, { enabled: view !== 'pending', keep: true })
  return (
    <>
      <PageHeader title={t('ECG Recordings')} />
      <Tabs value={view} onChange={(v) => { setView(v); setPage(1) }} options={[['pending', 'To record or send'], ['all', 'All recordings'], ['poor', 'Poor signal']]} />
      {view === 'pending' ? <ScreeningList search={false} status={['eligible', 'ecg_recorded', 'repeat_ecg']} link={(s) => `/nurse/screenings/${s.id}`} empty="No ECGs are pending." /> : (
        <Card flush>
          <Load query={list}>{(d) => <><Table rows={d.items} rowKey={(e) => e.id} columns={[
            { head: 'Screening', cell: (e) => <Link className="link" to={`/nurse/screenings/${e.screening_id}`}>{e.screening_code}</Link> },
            { head: 'Recorded', cell: (e) => dateTime(e.created_at) }, { head: 'Signal', cell: (e) => <QualityBadge ecg={e} /> },
            { head: 'Duration', cell: (e) => `${e.duration_seconds} s` }, { head: 'Device', cell: (e) => e.device },
            { head: '', align: 'right', cell: (e) => <Button size="sm" variant="secondary" onClick={() => setOpen(e)}>View waveform</Button> },
          ]} /><Pager page={d.page} size={d.page_size} total={d.total} onChange={setPage} /></>}</Load>
        </Card>
      )}
      <Dialog open={!!open} onClose={() => setOpen(null)} title={`ECG for ${open?.screening_code ?? ''}`} wide>{open && <EcgViewer ecgId={open.id} />}</Dialog>
    </>
  )
}

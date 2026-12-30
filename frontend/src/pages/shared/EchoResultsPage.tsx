import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { StatusBadge } from '../../components/badges'
import { Card, Load, PageHeader, Pager, Table } from '../../components/ui'
import { useGet, useRules } from '../../hooks'
import { query } from '../../services/api'
import type { EchoResult, Page, Referral } from '../../types'
import { date, INTERPRETATION } from '../../utils/format'

export function EchoResultsPage({ link, heading = 'Echo Results' }: { link: (r: Referral) => string; heading?: string }) {
  const { t } = useTranslation()
  const [page, setPage] = useState(1)
  const rules = useRules()
  const list = useGet<Page<EchoResult & { referral: Referral }>>(`/echo-results${query({ page, page_size: 15 })}`, { keep: true, refetchInterval: 20_000 })
  return (
    <>
      <PageHeader title={t(heading)} />
      <Card flush>
        <Load query={list}>{(d) => <><Table rows={d.items} rowKey={(r) => r.id} empty="No finalised Echo results yet." columns={[
          { head: 'Screening', cell: (r) => <Link className="link" to={link(r.referral)}>{r.referral.screening_code}</Link> },
          { head: 'Patient', cell: (r) => r.referral.patient.name ?? 'Name not recorded' },
          { head: 'Examined', cell: (r) => date(r.exam_date) }, { head: 'EF', align: 'right', cell: (r) => `${r.ef_percent}%` },
          { head: 'Physician interpretation', cell: (r) => INTERPRETATION[r.interpretation] },
          { head: 'Journey', cell: (r) => <StatusBadge status={r.referral.screening_status} label={rules.data?.statuses[r.referral.screening_status] ?? r.referral.screening_status} /> },
        ]} /><Pager page={d.page} size={d.page_size} total={d.total} onChange={setPage} /></>}</Load>
      </Card>
    </>
  )
}

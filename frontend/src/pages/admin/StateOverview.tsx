import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Bars, Lines } from '../../components/charts'
import { Badge, Card, Load, Metrics, PageHeader, Section, Stat, Table } from '../../components/ui'
import { FilterBar, useFilters } from '../../features/analytics/Filters'
import { Funnel } from '../../features/analytics/Funnel'
import { SourceNote, SourceTag } from '../../features/analytics/Source'
import { Meter } from '../../features/capacity/CapacityFacts'
import { useGet } from '../../hooks'
import { query } from '../../services/api'
import type { CapacityRow, Counts } from '../../types'
import { percent, shortDate } from '../../utils/format'

interface Data {
  totals: Counts & { phcs: number; active_phcs: number; ai_paused: number; echo_utilisation: number | null; booked: number; follow_ups: number; follow_ups_completed: number }
  trend: { date: string; screened: number; flagged: number }[]; districts: ({ district: string } & Counts)[]
}
type Site = { name: string } & Counts
interface Indicator { metric: string; label: string; value: number | null; numerator: number; denominator: number; threshold: string; status: 'ok' | 'breach' | 'too_few' }
interface Costs { result: { lines: { name: string; crore: number }[]; total_crore: number } }
const more = (to: string, text: string) => <Link className="link" to={to}>{text}</Link>

export function StateOverview() {
  const { t } = useTranslation()
  const [filters, setFilters] = useFilters()
  const data = useGet<Data>(`/analytics/overview${query({ ...filters })}`, { keep: true, refetchInterval: 30_000 })
  const sites = useGet<{ by_phc: Site[] }>(`/analytics/screening${query({ ...filters })}`, { keep: true })
  return (
    <>
      <PageHeader title={t('Programme overview')} note={<SourceNote />} />
      <FilterBar value={filters} onChange={setFilters} />
      <Load query={data}>
        {({ totals: d, trend, districts }) => (
          <div className="space-y-10">
            <Metrics>
              <Stat label="Total screenings" value={d.screened} note={`${d.active_phcs} of ${d.phcs} PHCs active`} to="/admin/screening" />
              <Stat label="AI-flagged cases" value={d.flagged} note="Simulated results" to="/admin/ai-monitoring" />
              <Stat label="Approved referrals" value={d.referrals} to="/admin/referrals" />
              <Stat label="Completed Echos" value={d.echo_completed} to="/admin/referrals" />
              <Stat label="Confirmed low EF" value={d.confirmed_low_ef} note="By a clinician, synthetic" />
              <Stat label="Echo capacity used" value={percent(d.echo_utilisation)} note="Next 14 days" to="/admin/capacity" />
              <Stat label="Follow-ups completed" value={percent(d.follow_ups ? d.follow_ups_completed / d.follow_ups : null)} note={`${d.follow_ups_completed} of ${d.follow_ups} ASHA tasks`} />
            </Metrics>

            <div className="grid items-start gap-8 xl:grid-cols-[3fr_2fr]">
              <Section title="Screening trend" action={<SourceTag />}>
                <Card><Lines label="Screenings and flagged results per day" x="day" data={trend.map((p) => ({ ...p, day: shortDate(p.date) }))} series={[['screened', 'Screened'], ['flagged', 'AI-flagged (simulated)']]} /></Card>
              </Section>
              <Section title="Referral completion" action={<SourceTag />}>
                <Card>
                  <Funnel label="Referral completion funnel" steps={[{ name: 'Approved by a doctor', count: d.referrals }, { name: 'Echo booked', count: d.booked }, { name: 'Echo completed', count: d.echo_completed }, { name: 'Treatment started', count: d.treatment_started, note: 'where needed' }]} />
                  <p className="mt-4 border-t border-line pt-3">{d.missed} missed {d.missed === 1 ? 'appointment' : 'appointments'} in this period. {more('/admin/referrals', 'Referral performance')}</p>
                </Card>
              </Section>
            </div>

            <Section title="District performance" action={<SourceTag />}>
              <div className="grid items-start gap-6 2xl:grid-cols-[2fr_3fr]">
                <Card><Bars label="Screened and flagged by district" x="name" series={[['screened', 'Screened'], ['flagged', 'AI-flagged (simulated)']]} data={districts.map((x) => ({ name: x.district, screened: x.screened, flagged: x.flagged }))} /></Card>
                <Card flush><Table rows={districts} rowKey={(r) => r.district} empty="No screenings match these filters." columns={[{ head: 'District', cell: (r) => r.district, sort: (r) => r.district }, ...COUNTS]} /></Card>
              </div>
            </Section>

            <Section title="Facility comparison" action={more('/admin/screening', 'Screening analytics')}>
              <Card flush><Load query={sites}>{(s) => <Table rows={s.by_phc} rowKey={(r) => r.name} empty="No screenings match these filters." columns={[{ head: 'PHC', cell: (r) => r.name, sort: (r) => r.name }, ...COUNTS]} />}</Load></Card>
            </Section>
          </div>
        )}
      </Load>
      <div className="mt-10 border-t border-line pt-8">
        <p className="mb-6 text-muted">The sections below cover the whole programme. The filters above do not change them.</p>
        <div className="grid items-start gap-8 xl:grid-cols-2">
          <EchoUse /><AiIndicators />
        </div>
        <div className="mt-10"><CostSummary /></div>
      </div>
    </>
  )
}

const COUNTS = ([['screened', 'Screened'], ['flagged', 'Flagged'], ['referrals', 'Referrals'], ['echo_completed', 'Echos completed'], ['confirmed_low_ef', 'Confirmed low EF'], ['missed', 'Missed']] as const)
  .map(([key, head]) => ({ head, align: 'right' as const, cell: (r: Counts) => r[key], sort: (r: Counts) => r[key] }))

function EchoUse() {
  const data = useGet<{ facilities: CapacityRow[] }>('/capacity')
  return (
    <Section title="Echo capacity use" action={more('/admin/capacity', 'Capacity management')}>
      <Card><Load query={data}>{(d) => (
        <>
          <ul className="space-y-4">{d.facilities.map((f) => <li key={f.echo_facility_id}><Meter value={f.booked_utilisation} label={`${f.name}: ${f.booked_slots} of ${f.total_slots} slots booked`} /></li>)}</ul>
          <p className="mt-4 text-xs text-muted">Bookings recorded for the next {d.facilities[0]?.horizon_days ?? 14} days.</p>
        </>
      )}</Load></Card>
    </Section>
  )
}

function AiIndicators() {
  const data = useGet<{ overall: Indicator[]; alerts: { status: string }[] }>('/monitoring')
  return (
    <Section title="AI monitoring" action={more('/admin/ai-monitoring', 'All indicators')}>
      <Card flush><Load query={data}>{(d) => (
        <>
          <Table rows={d.overall} rowKey={(i) => i.metric} columns={[
            { head: 'Indicator', cell: (i) => i.label }, { head: 'Value', align: 'right', cell: (i) => percent(i.value, 1) }, { head: 'Proposed range', cell: (i) => i.threshold },
            { head: 'Status', cell: (i) => <Badge tone={i.status === 'ok' ? 'good' : i.status === 'breach' ? 'bad' : 'neutral'}>{i.status === 'ok' ? 'In range' : i.status === 'breach' ? 'Outside range' : 'Too few cases'}</Badge> },
          ]} />
          <p className="border-t border-line px-4 py-3 text-xs text-muted">Simulated AI results. The ranges are proposed and not validated clinical standards. Open alerts: {d.alerts.filter((a) => a.status === 'open').length}.</p>
        </>
      )}</Load></Card>
    </Section>
  )
}

function CostSummary() {
  const data = useGet<Costs>('/costs')
  return (
    <Section title="Programme cost" note="Proposed yearly estimate at 1,000 PHCs. Not actual spending." action={<span className="flex items-center gap-3"><SourceTag kind="projection" />{more('/admin/costs', 'Cost analysis')}</span>}>
      <div className="rounded-md border border-dashed border-rule bg-white p-4"><Load query={data}>{(d) => (
        <div className="grid items-center gap-6 md:grid-cols-[14rem_1fr]">
          <div><div className="text-[0.8125rem] text-muted">Estimated total per year</div><div className="mt-1 font-heading text-[1.75rem] font-semibold tabular-nums">₹{d.result.total_crore.toFixed(2)} crore</div></div>
          <Bars label="Estimated yearly cost in crore rupees" x="name" series={[['crore', '₹ crore']]} data={d.result.lines.map((l) => ({ name: l.name, crore: l.crore }))} />
        </div>
      )}</Load></div>
    </Section>
  )
}

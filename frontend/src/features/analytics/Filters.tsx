import { useState } from 'react'
import { Button } from '../../components/ui'
import { useGet } from '../../hooks'
import type { District, Facility, List } from '../../types'

export interface FilterValues { date_from: string; date_to: string; district_id: string; phc_id: string; chc_id: string; echo_facility_id: string; age_group: string; gender: string }
const EMPTY: FilterValues = { date_from: '', date_to: '', district_id: '', phc_id: '', chc_id: '', echo_facility_id: '', age_group: '', gender: '' }
export const useFilters = () => useState<FilterValues>(EMPTY)

export function FilterBar({ value, onChange }: { value: FilterValues; onChange: (v: FilterValues) => void }) {
  const districts = useGet<List<District>>('/districts')
  const facilities = useGet<List<Facility>>('/facilities')
  const inDistrict = (facilities.data?.items ?? []).filter((f) => !value.district_id || f.district_id === value.district_id)
  const set = (key: keyof FilterValues, v: string) => onChange({ ...value, [key]: v, ...(key === 'district_id' ? { phc_id: '', chc_id: '', echo_facility_id: '' } : {}) })
  const select = (key: keyof FilterValues, label: string, options: [string, string][]) => (
    <label className="block"><span className="mb-1 block text-xs text-muted">{label}</span>
      <select className="control py-1.5!" value={value[key]} onChange={(e) => set(key, e.target.value)}><option value="">All</option>{options.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>
  )
  const extra = (['phc_id', 'chc_id', 'echo_facility_id', 'age_group', 'gender'] as const).filter((k) => value[k]).length
  const [more, setMore] = useState(false)
  const field = 'control py-1.5!'
  return (
    <section aria-label="Filters" className="mb-6 border-y border-line py-3">
      <div className="grid grid-cols-2 items-end gap-3 md:flex md:flex-wrap">
        <label className="block"><span className="mb-1 block text-xs text-muted">From</span><input type="date" className={field} value={value.date_from} max={value.date_to || undefined} onChange={(e) => set('date_from', e.target.value)} /></label>
        <label className="block"><span className="mb-1 block text-xs text-muted">To</span><input type="date" className={field} value={value.date_to} min={value.date_from || undefined} onChange={(e) => set('date_to', e.target.value)} /></label>
        {select('district_id', 'District', (districts.data?.items ?? []).map((d) => [d.id, d.name]))}
        <div className="flex gap-1">
          <Button variant="ghost" aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Fewer filters' : `More filters${extra ? ` (${extra})` : ''}`}</Button>
          {Object.values(value).some(Boolean) && <Button variant="ghost" onClick={() => onChange(EMPTY)}>Clear</Button>}
        </div>
      </div>
      {more && (
        <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          {select('phc_id', 'PHC', inDistrict.filter((f) => f.type === 'PHC').map((f) => [f.id, f.name]))}
          {select('chc_id', 'CHC or hospital', inDistrict.filter((f) => f.type !== 'PHC').map((f) => [f.id, f.name]))}
          {select('echo_facility_id', 'Echo facility', inDistrict.filter((f) => f.echo).map((f) => [f.echo!.id, f.name]))}
          {select('age_group', 'Age group', [['18-39', '18 to 39'], ['40-59', '40 to 59'], ['60 and over', '60 and over']])}
          {select('gender', 'Gender', [['female', 'Female'], ['male', 'Male'], ['other', 'Other']])}
        </div>
      )}
    </section>
  )
}

import { Bar, BarChart, CartesianGrid, LabelList, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

const SERIES = ['var(--color-series-1)', 'var(--color-series-2)']
const AXIS = { fontSize: 12, fill: 'var(--color-muted)' }
const tip = { contentStyle: { borderRadius: 6, boxShadow: 'none', borderColor: 'var(--color-line)', fontSize: 12 }, labelStyle: { color: 'var(--color-ink)', fontWeight: 600 }, itemStyle: { color: 'var(--color-ink)' } }
const legend = { wrapperStyle: { fontSize: 12 }, formatter: (v: string) => <span style={{ color: 'var(--color-ink)' }}>{v}</span> }

type Row = Record<string, string | number>
interface Props { data: Row[]; x: string; series: [key: string, name: string][]; height?: number; label: string }

export function Lines({ data, x, series, height = 260, label }: Props) {
  return (
    <figure aria-label={label} style={{ height }}>
      <ResponsiveContainer>
        <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: -20 }}>
          <CartesianGrid vertical={false} stroke="var(--color-line)" />
          <XAxis dataKey={x} tick={AXIS} tickLine={false} axisLine={{ stroke: 'var(--color-line)' }} minTickGap={28} />
          <YAxis allowDecimals={false} tick={AXIS} tickLine={false} axisLine={false} />
          <Tooltip {...tip} />
          {series.length > 1 && <Legend {...legend} itemSorter={null} iconType="plainline" />}
          {series.map(([key, name], i) => <Line key={key} dataKey={key} name={name} stroke={SERIES[i]} strokeWidth={2} dot={false} activeDot={{ r: 4 }} isAnimationActive={false} />)}
        </LineChart>
      </ResponsiveContainer>
    </figure>
  )
}

export function Bars({ data, x, series, height, label }: Props) {
  const tall = height ?? Math.max(140, data.length * (series.length * 18 + 14) + 40)
  return (
    <figure aria-label={label} style={{ height: tall }}>
      <ResponsiveContainer>
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 44, bottom: 0, left: 0 }} barGap={2}>
          <XAxis type="number" hide domain={[0, 'dataMax']} />
          <YAxis type="category" dataKey={x} width={150} tick={AXIS} tickLine={false} axisLine={false} />
          <Tooltip {...tip} cursor={{ fill: 'var(--color-subtle)' }} />
          {series.length > 1 && <Legend {...legend} itemSorter={null} />}
          {series.map(([key, name], i) => (
            <Bar key={key} dataKey={key} name={name} fill={SERIES[i]} barSize={14} radius={[0, 4, 4, 0]} isAnimationActive={false}>
              <LabelList dataKey={key} position="right" style={{ fontSize: 12, fill: 'var(--color-ink)' }} formatter={(v) => (typeof v === 'number' ? v.toLocaleString('en-IN') : v)} />
            </Bar>
          ))}
        </BarChart>
      </ResponsiveContainer>
    </figure>
  )
}

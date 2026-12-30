import { useEffect, useRef, useState } from 'react'
import { ZoomIn, ZoomOut } from 'lucide-react'
import { Button, Load } from '../../components/ui'
import { useGet } from '../../hooks'

interface Waveform { sampling_rate: number; duration_seconds: number; leads: Record<string, number[]> }
const GRID = [['I', 'aVR', 'V1', 'V4'], ['II', 'aVL', 'V2', 'V5'], ['III', 'aVF', 'V3', 'V6']]
const ZOOM = [1, 1.5, 2, 3]
const SECONDS = 10
const ROW_MM = 26 // vertical space per row, at 10 mm/mV

/** Standard 3x4 layout with a lead II rhythm strip, or one lead at full length. */
export function EcgViewer({ ecgId }: { ecgId: string }) {
  const query = useGet<Waveform>(`/ecg/recordings/${ecgId}/waveform`)
  const [lead, setLead] = useState('')
  const [zoom, setZoom] = useState(1)
  return (
    <Load query={query}>
      {(data) => (
        <div>
          <div className="no-print mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-muted">View
              <select className="control w-auto! py-1!" value={lead} onChange={(e) => setLead(e.target.value)}>
                <option value="">All 12 leads</option>
                {Object.keys(data.leads).map((l) => <option key={l} value={l}>Lead {l}</option>)}
              </select>
            </label>
              <div className="flex items-center gap-1" role="group" aria-label="Zoom">
                <Button size="sm" variant="secondary" aria-label="Zoom out" disabled={zoom === ZOOM[0]} onClick={() => setZoom(ZOOM[ZOOM.indexOf(zoom) - 1])}><ZoomOut className="size-4" /></Button>
                <span className="w-11 text-center text-xs tabular-nums" aria-live="polite">{zoom * 100}%</span>
                <Button size="sm" variant="secondary" aria-label="Zoom in" disabled={zoom === ZOOM.at(-1)} onClick={() => setZoom(ZOOM[ZOOM.indexOf(zoom) + 1])}><ZoomIn className="size-4" /></Button>
              </div>
            </div>
            <span className="text-xs text-muted tabular-nums">25 mm/s, 10 mm/mV grid, {data.sampling_rate} Hz</span>
          </div>
          <div className="overflow-x-auto rounded-md border border-line focus-visible:outline-2" tabIndex={0} role="group" aria-label="ECG trace. Scroll sideways to see all of it."><Trace data={data} lead={lead} zoom={zoom} /></div>
        </div>
      )}
    </Load>
  )
}

function Trace({ data, lead, zoom }: { data: Waveform; lead: string; zoom: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [room, setRoom] = useState(0)
  const width = room * zoom
  const rows = lead ? 2 : 4
  useEffect(() => {
    const box = ref.current?.parentElement
    if (!box) return
    const observer = new ResizeObserver(() => setRoom(Math.max(680, box.clientWidth)))
    observer.observe(box)
    return () => observer.disconnect()
  }, [])
  const mm = width / (SECONDS * 25)
  const height = Math.round(rows * ROW_MM * mm)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas || !width) return
    const ratio = window.devicePixelRatio || 1
    canvas.width = width * ratio
    canvas.height = height * ratio
    const ctx = canvas.getContext('2d')!
    ctx.scale(ratio, ratio)
    const css = getComputedStyle(document.documentElement)
    const colour = (name: string) => css.getPropertyValue(`--color-${name}`).trim()
    ctx.fillStyle = colour('white')
    ctx.fillRect(0, 0, width, height)
    for (const [step, line] of [[1, 'ecg-minor'], [5, 'ecg-major']] as const) {
      if (step === 1 && mm < 3) continue
      ctx.strokeStyle = colour(line)
      ctx.lineWidth = 1
      ctx.beginPath()
      for (let x = 0; x <= width; x += step * mm) { ctx.moveTo(Math.round(x) + 0.5, 0); ctx.lineTo(Math.round(x) + 0.5, height) }
      for (let y = 0; y <= height; y += step * mm) { ctx.moveTo(0, Math.round(y) + 0.5); ctx.lineTo(width, Math.round(y) + 0.5) }
      ctx.stroke()
    }
    const draw = (name: string, startSecond: number, seconds: number, top: number, rowHeight: number) => {
      const samples = data.leads[name]
      const baseline = top + rowHeight * 0.58
      const from = Math.floor(startSecond * data.sampling_rate)
      const count = Math.floor(seconds * data.sampling_rate)
      ctx.save()
      ctx.beginPath()
      ctx.rect(startSecond * 25 * mm, top, seconds * 25 * mm, rowHeight)
      ctx.clip()
      ctx.strokeStyle = colour('ink')
      ctx.lineWidth = 1.4
      ctx.lineJoin = 'round'
      ctx.beginPath()
      for (let i = 0; i < count && from + i < samples.length; i++) {
        const x = (startSecond + i / data.sampling_rate) * 25 * mm
        const y = baseline - samples[from + i] * 10 * mm
        if (i) ctx.lineTo(x, y)
        else ctx.moveTo(x, y)
      }
      ctx.stroke()
      ctx.fillStyle = colour('ink')
      ctx.font = '600 12px "Inter Variable", sans-serif'
      ctx.fillText(name, startSecond * 25 * mm + 6, top + 16)
      ctx.restore()
    }
    const row = height / rows
    if (lead) draw(lead, 0, SECONDS, 0, height)
    else {
      GRID.forEach((names, r) => names.forEach((name, c) => draw(name, c * 2.5, 2.5, r * row, row)))
      draw('II', 0, SECONDS, 3 * row, row)
    }
  }, [data, lead, width, height, mm, rows])

  return <canvas ref={ref} role="img" aria-label={lead ? `ECG waveform, lead ${lead}` : 'ECG waveform, 12 leads with lead II rhythm strip'} style={{ width: width || '100%', height, display: 'block' }} />
}

import clsx from 'clsx'
import { CheckCircle2, OctagonAlert, X } from 'lucide-react'
import { useSyncExternalStore } from 'react'

interface Toast { id: number; message: string; tone: 'good' | 'bad' }
let items: Toast[] = []
let next = 1
const listeners = new Set<() => void>()
const emit = (list: Toast[]) => { items = list; listeners.forEach((l) => l()) }
const push = (message: string, tone: Toast['tone']) => {
  const id = next++
  emit([...items, { id, message, tone }])
  setTimeout(() => emit(items.filter((t) => t.id !== id)), tone === 'bad' ? 8000 : 4000)
}
export const toast = { success: (m: string) => push(m, 'good'), error: (e: unknown) => push(e instanceof Error ? e.message : String(e), 'bad') }

export function Toaster() {
  const list = useSyncExternalStore((l) => { listeners.add(l); return () => void listeners.delete(l) }, () => items)
  return (
    <div className="no-print fixed right-4 bottom-20 left-4 z-60 flex flex-col items-end gap-2 md:bottom-4" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} role={t.tone === 'bad' ? 'alert' : 'status'} className={clsx('appear flex w-full max-w-sm items-start gap-2.5 rounded-md border border-l-4 border-line bg-white px-4 py-3 shadow-md', t.tone === 'bad' ? 'border-l-bad' : 'border-l-good')}>
          {t.tone === 'good' ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-good" aria-hidden /> : <OctagonAlert className="mt-0.5 size-4 shrink-0 text-bad" aria-hidden />}
          <span className="flex-1">{t.message}</span>
          <button type="button" aria-label="Dismiss" onClick={() => emit(items.filter((x) => x.id !== t.id))}><X className="size-4" /></button>
        </div>
      ))}
    </div>
  )
}

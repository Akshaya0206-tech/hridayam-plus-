import * as RadixDialog from '@radix-ui/react-dialog'
import * as RadixMenu from '@radix-ui/react-dropdown-menu'
import clsx from 'clsx'
import { AlertTriangle, ArrowDown, ArrowUp, CheckCircle2, ChevronLeft, ChevronRight, ChevronsUpDown, Info, LoaderCircle, MoreHorizontal, OctagonAlert, X, type LucideIcon } from 'lucide-react'
import { cloneElement, useId, useState, type ButtonHTMLAttributes, type ReactElement, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { ApiError, isOffline } from '../services/api'

/* ---------- buttons ---------- */
type Variant = 'primary' | 'secondary' | 'danger' | 'ghost'
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-brand text-white hover:bg-brand-dark',
  secondary: 'border border-rule bg-white text-ink hover:border-edge hover:bg-page',
  danger: 'bg-bad text-white hover:bg-bad-dark',
  ghost: 'text-brand hover:bg-rose',
}
const button = (variant: Variant, size: 'md' | 'lg' | 'sm', extra?: string) =>
  clsx('inline-flex items-center justify-center gap-2 rounded-md font-medium whitespace-nowrap disabled:opacity-50',
    { sm: 'min-h-8 px-2.5 text-xs max-md:min-h-11 max-md:px-3.5 max-md:text-sm', md: 'min-h-10 px-4 text-sm', lg: 'min-h-12 px-5 text-base' }[size], VARIANTS[variant], extra)

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> { variant?: Variant; size?: 'sm' | 'md' | 'lg'; busy?: boolean; icon?: LucideIcon }
export function Button({ variant = 'primary', size = 'md', busy, icon: Icon, children, className, disabled, ...rest }: ButtonProps) {
  return (
    <button type="button" className={button(variant, size, className)} disabled={disabled || busy} {...rest}>
      {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : Icon && <Icon className="size-4" aria-hidden />}
      {children}
    </button>
  )
}
export function LinkButton({ to, variant = 'primary', size = 'md', icon: Icon, children }: { to: string; variant?: Variant; size?: 'sm' | 'md' | 'lg'; icon?: LucideIcon; children: ReactNode }) {
  return <Link to={to} className={button(variant, size)}>{Icon && <Icon className="size-4" aria-hidden />}{children}</Link>
}

/* ---------- layout ---------- */
export function PageHeader({ title, note, children }: { title: string; note?: ReactNode; children?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h1 className="text-[1.375rem] leading-tight font-semibold tracking-tight wrap-anywhere md:text-[1.75rem]">{title}</h1>
        {note && <div className="mt-1.5 max-w-2xl text-muted">{note}</div>}
      </div>
      {children && <div className="no-print flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  )
}
/** A heading that groups content without another box around it. */
export function Section({ title, note, action, children, className }: { title: ReactNode; note?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={clsx('min-w-0', className)}>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <div><h2 className="text-lg font-semibold">{title}</h2>{note && <p className="mt-0.5 text-muted">{note}</p>}</div>
        {action}
      </div>
      {children}
    </section>
  )
}
export function Card({ title, action, children, className, flush }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={clsx('@container min-w-0 rounded-md border border-line bg-white', className)}>
      {title && (
        <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line px-4 py-2.5">
          <h2 className="text-[0.9375rem] font-medium">{title}</h2>
          {action}
        </div>
      )}
      <div className={flush ? undefined : 'p-4'}>{children}</div>
    </section>
  )
}
/** One panel of figures separated by hairlines, instead of a wall of cards. */
export const Metrics = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div className={clsx('overflow-hidden rounded-md border border-line bg-white', className)}>
    <div className="-mr-px -mb-px grid grid-cols-2 sm:grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))]">{children}</div>
  </div>
)
export function Stat({ label, value, note, to, tone }: { label: string; value: ReactNode; note?: ReactNode; to?: string; tone?: 'bad' | 'warn' }) {
  const Icon = tone && ICONS[tone]
  const body = (
    <>
      <div className="text-[0.8125rem] text-muted">{label}</div>
      <div className={clsx('mt-1 flex items-center gap-2 font-heading text-[1.75rem] leading-9 font-semibold tabular-nums', tone === 'bad' ? 'text-bad' : tone === 'warn' ? 'text-warn-ink' : 'text-ink')}>{value}{Icon && <Icon className="size-4" aria-label="Needs attention" />}</div>
      {note && <div className="mt-0.5 text-xs text-muted">{note}</div>}
    </>
  )
  const style = 'block border-r border-b border-line px-4 py-3.5'
  return to ? <Link to={to} className={clsx(style, 'hover:bg-page focus-visible:-outline-offset-2')}>{body}</Link> : <div className={style}>{body}</div>
}

export function Facts({ items, columns = 2 }: { items: [string, ReactNode][]; columns?: 1 | 2 | 3 | 4 }) {
  return (
    <div className="@container">
      <dl className={clsx('grid gap-x-6 gap-y-3', { 1: '', 2: '@md:grid-cols-2', 3: '@md:grid-cols-2 @2xl:grid-cols-3', 4: 'grid-cols-2 @2xl:grid-cols-4' }[columns])}>
        {items.map(([k, v]) => (
          <div key={k} className="min-w-0"><dt className="text-xs text-muted">{k}</dt><dd className="mt-0.5 tabular-nums wrap-anywhere">{v || '-'}</dd></div>
        ))}
      </dl>
    </div>
  )
}
/** Secondary detail that stays one click away. */
export function Disclosure({ title, children, open, flush }: { title: ReactNode; children: ReactNode; open?: boolean; flush?: boolean }) {
  return (
    <details open={open} className="group min-w-0 rounded-md border border-line bg-white">
      <summary className="flex min-h-12 flex-wrap items-center gap-2 px-4 py-2.5 font-heading text-[0.9375rem] font-medium hover:bg-page">
        <ChevronRight className="size-4 text-muted transition-transform group-open:rotate-90" aria-hidden />{title}
      </summary>
      <div className={clsx('border-t border-line', !flush && 'p-4')}>{children}</div>
    </details>
  )
}

/* ---------- status ---------- */
export type Tone = 'neutral' | 'info' | 'good' | 'warn' | 'bad'
const DOT: Record<Tone, string> = { neutral: 'bg-taupe', info: 'bg-info', good: 'bg-good', warn: 'bg-warn', bad: 'bg-bad' }
const ICONS: Record<'warn' | 'bad', LucideIcon> = { warn: AlertTriangle, bad: OctagonAlert }
/** A plain text label with a small marker. Urgent states carry an icon as well as colour. */
export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={clsx('inline-flex items-center gap-1.5 text-[0.8125rem]', tone === 'bad' && 'font-medium text-bad')}>
      {tone === 'bad' ? <OctagonAlert className="size-3.5 shrink-0" aria-hidden /> : <span className={clsx('size-2 shrink-0 rounded-full', DOT[tone])} aria-hidden />}
      <span>{children}</span>
    </span>
  )
}
/** A small outlined word, for labels that describe where something comes from. */
export const Tag = ({ children }: { children: ReactNode }) => <span className="inline-flex items-center rounded border border-rule bg-page px-1.5 py-0.5 font-sans text-xs font-normal whitespace-nowrap text-muted">{children}</span>
export const SimulatedTag = () => <Tag>Simulated result</Tag>

const ALERT: Record<Tone, [style: string, icon: string, Icon: LucideIcon]> = {
  neutral: ['border-line bg-white', 'text-muted', Info], info: ['border-info/40 bg-info-soft', 'text-info', Info], good: ['border-good/40 bg-good-soft', 'text-good', CheckCircle2],
  warn: ['border-warn/50 bg-warn-soft', 'text-warn-ink', AlertTriangle], bad: ['border-bad bg-bad-soft border-l-4', 'text-bad', OctagonAlert],
}
export function Alert({ tone = 'info', title, children, className }: { tone?: Tone; title?: ReactNode; children?: ReactNode; className?: string }) {
  const [style, colour, Icon] = ALERT[tone]
  return (
    <div role={tone === 'bad' ? 'alert' : 'note'} className={clsx('flex gap-3 rounded-md border px-4 py-3', style, className)}>
      <Icon className={clsx('mt-0.5 size-4 shrink-0', colour)} aria-hidden />
      <div className="min-w-0 flex-1">{title && <div className="font-semibold">{title}</div>}{children}</div>
    </div>
  )
}

/* ---------- async states ---------- */
export function Loading() {
  const { t } = useTranslation()
  return (
    <div className="space-y-3 p-4" role="status" data-loading>
      <span className="sr-only">{t('Loading')}</span>
      <div className="skeleton h-5 w-1/3" /><div className="skeleton h-10" /><div className="skeleton h-10" /><div className="skeleton h-10 w-4/5" />
    </div>
  )
}
export function ErrorNote({ error, retry }: { error: unknown; retry?: () => void }) {
  const { t } = useTranslation()
  const message = error instanceof Error ? error.message : 'Something went wrong.'
  return (
    <Alert tone={isOffline(error) ? 'warn' : 'bad'} title={isOffline(error) ? t('You are offline') : undefined}>
      {isOffline(error) ? 'This page needs a connection. It will load when you are back online.' : message}
      {retry && !(error instanceof ApiError && error.status === 404) && <div className="mt-2"><Button size="sm" variant="secondary" onClick={retry}>{t('Try again')}</Button></div>}
    </Alert>
  )
}
export const Empty = ({ children }: { children: ReactNode }) => <div className="px-4 py-8 text-muted">{children}</div>

interface QueryLike<T> { data: T | undefined; error: unknown; isPending: boolean; refetch: () => unknown }
/** Renders loading and error states once, so pages only describe the success case. */
export function Load<T>({ query, children }: { query: QueryLike<T>; children: (data: T) => ReactNode }) {
  if (query.data !== undefined) return <>{children(query.data)}</>
  return query.isPending ? <Loading /> : <ErrorNote error={query.error} retry={() => void query.refetch()} />
}

/* ---------- table ---------- */
/** `sort` makes a column sortable. Use it only when the table holds every row, never on one page of a longer list. */
export interface Column<T> { head: string; cell: (row: T) => ReactNode; align?: 'right'; sort?: (row: T) => string | number }
export function Table<T>({ rows, columns, rowKey, empty, caption }: { rows: T[]; columns: Column<T>[]; rowKey: (row: T) => string; empty?: ReactNode; caption?: string }) {
  const [order, setOrder] = useState<{ column: number; down: boolean } | null>(null)
  if (!rows.length) return <Empty>{empty ?? 'No records.'}</Empty>
  const by = order && columns[order.column]?.sort
  const shown = by ? [...rows].sort((a, b) => { const [x, y] = [by(a), by(b)]; return (x < y ? -1 : x > y ? 1 : 0) * (order.down ? -1 : 1) }) : rows
  return (
    <div className="overflow-x-auto">
      <table role="table" className="data-table w-full text-left text-[0.8125rem]">
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead role="rowgroup" className="border-b border-line text-xs text-muted">
          <tr role="row">{columns.map((c, i) => {
            const active = order?.column === i
            const Icon = !active ? ChevronsUpDown : order.down ? ArrowDown : ArrowUp
            return (
              <th key={i} scope="col" role="columnheader" aria-sort={active ? (order.down ? 'descending' : 'ascending') : undefined} className={clsx('px-4 py-2.5 font-medium whitespace-nowrap', c.align && 'text-right')}>
                {c.sort ? <button type="button" className="inline-flex items-center gap-1 hover:text-ink" onClick={() => setOrder({ column: i, down: active ? !order.down : c.align === 'right' })}>{c.head}<Icon className="size-3" aria-hidden /></button> : c.head}
              </th>
            )
          })}</tr>
        </thead>
        <tbody role="rowgroup" className="divide-y divide-line">
          {shown.map((r) => (
            <tr role="row" key={rowKey(r)} className="hover:bg-page">
              {columns.map((c, i) => <td role="cell" key={i} data-label={c.head} className={clsx('px-4 py-2.5 align-middle', c.align && 'text-right tabular-nums')}>{c.cell(r)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
/** Row actions that are not the main one. */
export function Menu({ label, items }: { label: string; items: { label: string; onSelect: () => void; danger?: boolean; disabled?: boolean }[] }) {
  return (
    <RadixMenu.Root>
      <RadixMenu.Trigger className="inline-grid size-9 max-md:size-11 place-items-center rounded-md text-muted hover:bg-subtle hover:text-ink" aria-label={label}><MoreHorizontal className="size-4" /></RadixMenu.Trigger>
      <RadixMenu.Portal>
        <RadixMenu.Content align="end" sideOffset={4} className="appear z-50 min-w-44 rounded-md border border-line bg-white p-1 shadow-md">
          {items.map((i) => <RadixMenu.Item key={i.label} disabled={i.disabled} onSelect={i.onSelect} className={clsx('cursor-pointer rounded px-3 py-2 outline-none data-disabled:opacity-50 data-highlighted:bg-rose', i.danger && 'text-bad')}>{i.label}</RadixMenu.Item>)}
        </RadixMenu.Content>
      </RadixMenu.Portal>
    </RadixMenu.Root>
  )
}
export function Pager({ page, size, total, onChange }: { page: number; size: number; total: number; onChange: (page: number) => void }) {
  const last = Math.max(1, Math.ceil(total / size))
  if (last === 1) return null
  return (
    <div className="flex items-center justify-between gap-2 border-t border-line px-4 py-2 text-muted">
      <span className="tabular-nums">{(page - 1) * size + 1} to {Math.min(total, page * size)} of {total}</span>
      <span className="flex gap-1">
        <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => onChange(page - 1)} aria-label="Previous page"><ChevronLeft className="size-4" /></Button>
        <Button size="sm" variant="secondary" disabled={page >= last} onClick={() => onChange(page + 1)} aria-label="Next page"><ChevronRight className="size-4" /></Button>
      </span>
    </div>
  )
}

/* ---------- forms ---------- */
export function Field({ label, error, hint, required, children }: { label: string; error?: string; hint?: ReactNode; required?: boolean; children: ReactElement<{ id?: string }> }) {
  const id = useId()
  const describedBy = error || hint ? `${id}-note` : undefined
  return (
    <div>
      <label htmlFor={id} className="mb-1 block font-medium">{label}{required && <span className="text-bad" aria-hidden> *</span>}</label>
      {cloneElement(children, { id, 'aria-invalid': error ? 'true' : undefined, 'aria-describedby': describedBy } as object)}
      {(error || hint) && <p id={describedBy} className={clsx('mt-1 text-xs', error ? 'text-bad' : 'text-muted')}>{error ?? hint}</p>}
    </div>
  )
}
export function CheckList({ options, value, onChange, legend, tone }: { options: { key: string; label: string }[]; value: string[]; onChange: (v: string[]) => void; legend: string; tone?: 'bad' }) {
  return (
    <fieldset>
      <legend className="mb-2 font-medium">{legend}</legend>
      <div className="@container"><div className="grid gap-2 @lg:grid-cols-2">
        {options.map((o) => (
          <label key={o.key} className={clsx('choice', tone === 'bad' && 'has-checked:border-bad has-checked:bg-bad-soft')}>
            <input type="checkbox" checked={value.includes(o.key)} onChange={(e) => onChange(e.target.checked ? [...value, o.key] : value.filter((k) => k !== o.key))} />
            {o.label}
          </label>
        ))}
      </div></div>
    </fieldset>
  )
}
export function Tabs<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <div className="mb-4 flex gap-1 overflow-x-auto border-b border-line" role="group">
      {options.map(([key, label]) => (
        <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}
          className={clsx('-mb-px min-h-11 border-b-2 px-3 whitespace-nowrap', value === key ? 'border-brand font-medium text-brand' : 'border-transparent text-muted hover:text-ink')}>{label}</button>
      ))}
    </div>
  )
}
export function Dialog({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  return (
    <RadixDialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="appear fixed inset-0 z-40 bg-ink/50" />
        <RadixDialog.Content aria-describedby={undefined} className={clsx('fixed top-1/2 left-1/2 z-50 max-h-[90dvh] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-md bg-white shadow-lg appear', wide ? 'max-w-2xl' : 'max-w-md')}>
          <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-white px-4 py-3">
            <RadixDialog.Title className="text-base font-semibold">{title}</RadixDialog.Title>
            <RadixDialog.Close className="rounded-md p-1.5 hover:bg-subtle" aria-label="Close"><X className="size-4" /></RadixDialog.Close>
          </div>
          <div className="p-4">{children}</div>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  )
}
/** Asks once more before something that cannot be undone. */
export function Confirm({ open, onClose, title, children, action, onConfirm, busy }: { open: boolean; onClose: () => void; title: string; children: ReactNode; action: string; onConfirm: () => void; busy?: boolean }) {
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      <div>{children}</div>
      <div className="mt-5 flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Go back</Button><Button variant="danger" busy={busy} onClick={onConfirm}>{action}</Button></div>
    </Dialog>
  )
}

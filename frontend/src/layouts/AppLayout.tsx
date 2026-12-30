import * as Menu from '@radix-ui/react-dropdown-menu'
import clsx from 'clsx'
import { Bell, Check, ChevronRight, LogOut, Menu as MenuIcon, PanelLeftClose, PanelLeftOpen, Search, Settings, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Disclaimer, Logo } from '../components/Logo'
import { SyncStatus } from '../components/SyncStatus'
import { useGet, useSession } from '../hooks'
import { LANGUAGES } from '../locales'
import { changeLanguage, signOut } from '../services/auth'
import type { Language } from '../types'
import { ROLE_HOME, ROLE_SEARCH, type NavItem } from './roles'

const COLLAPSE = 'hp.sidebar'
/** Names for pages that are opened from a list, used in the breadcrumb. */
const DETAIL: Record<string, string> = { screenings: 'Screening record', review: 'Clinical review', referrals: 'Echo examination', tasks: 'Follow-up task', patients: 'Patient record', journeys: 'Patient journey' }

/** `focus` marks work screens that need width: the sidebar starts collapsed there on laptops unless the user has chosen. */
export function AppLayout({ nav, mobileNav, focus }: { nav: NavItem[]; mobileNav?: NavItem[]; focus?: RegExp }) {
  const { t, i18n } = useTranslation()
  const { user } = useSession()!
  const [open, setOpen] = useState(false)
  const [choice, setChoice] = useState(() => localStorage.getItem(COLLAPSE))
  const { pathname } = useLocation()
  useEffect(() => { setOpen(false); window.scrollTo(0, 0) }, [pathname])
  const home = ROLE_HOME[user.role]
  const within = (to: string) => pathname === `${home}${to}` || pathname.startsWith(`${home}${to}/`)
  const group = nav.find((n) => n.tabs?.some(([to]) => within(to)))
  const narrow = choice ? choice === 'closed' : !!focus?.test(pathname) && window.innerWidth < 1600
  const toggle = () => { const next = narrow ? 'open' : 'closed'; localStorage.setItem(COLLAPSE, next); setChoice(next) }
  const facility = user.facilities[0]?.name ?? 'State programme office'

  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-70 focus:bg-white focus:p-3">Skip to content</a>
      <Disclaimer />
      <div className="flex flex-1">
        {open && <button type="button" aria-label="Close menu" className="appear fixed inset-0 z-30 bg-ink/50 lg:hidden" onClick={() => setOpen(false)} />}
        <aside className={clsx('no-print on-dark z-40 w-60 shrink-0 bg-ink text-white/80 max-lg:fixed max-lg:inset-y-0 max-lg:left-0 lg:transition-[width] lg:duration-200', narrow && 'lg:w-16', !open && 'max-lg:hidden')}>
          <div className="flex h-dvh flex-col overflow-x-hidden overflow-y-auto lg:sticky lg:top-7 lg:h-[calc(100dvh-1.75rem)]">
            <div className="flex h-16 shrink-0 items-center justify-between px-4">
              <span className={clsx(narrow && 'lg:hidden')}><Logo light /></span>
              {narrow && <span className="max-lg:hidden"><Logo compact /></span>}
              <button type="button" className="grid size-11 place-items-center lg:hidden" aria-label="Close menu" onClick={() => setOpen(false)}><X className="size-5" /></button>
            </div>
            <nav aria-label="Main" className="flex-1 px-3 py-2">
              {nav.map(({ to, label, icon: Icon, end, tabs, section }) => (
                <div key={to}>
                  {section && (narrow ? <div className="my-3 border-t border-white/10 max-lg:hidden" /> : null)}
                  {section && <div className={clsx('px-3 pt-5 pb-1.5 text-xs text-taupe', narrow && 'lg:hidden')}>{t(section)}</div>}
                  <NavLink to={`${home}${to}`} end={end} onClick={() => setOpen(false)} title={narrow ? t(label) : undefined}
                    className={({ isActive }) => clsx('mb-0.5 flex min-h-10 items-center gap-3 rounded-md px-3 py-2', narrow && 'lg:justify-center lg:px-0', isActive || tabs?.some(([tab]) => within(tab)) ? 'bg-brand font-medium text-white' : 'hover:bg-white/8 hover:text-white')}>
                    <Icon className="size-4 shrink-0" strokeWidth={1.75} aria-hidden /><span className={clsx(narrow && 'lg:sr-only')}>{t(label)}</span>
                  </NavLink>
                </div>
              ))}
            </nav>
            <div className="border-t border-white/10 p-3">
              <div className={clsx('px-3 py-1', narrow && 'lg:hidden')}>
                <div className="font-medium text-white">{user.name}</div>
                <div className="text-xs text-taupe">{user.role_name}</div>
              </div>
              <button type="button" title={narrow ? t('Sign out') : undefined} onClick={() => void signOut()} className={clsx('flex min-h-10 w-full items-center gap-3 rounded-md px-3 hover:bg-white/8 hover:text-white', narrow && 'lg:justify-center lg:px-0')}>
                <LogOut className="size-4 shrink-0" strokeWidth={1.75} aria-hidden /><span className={clsx(narrow && 'lg:sr-only')}>{t('Sign out')}</span>
              </button>
            </div>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="no-print sticky top-0 z-20 flex h-16 lg:top-7 items-center gap-2 border-b border-line bg-page px-4 md:gap-3 md:px-6">
            <button type="button" className={clsx('-ml-2 grid size-11 shrink-0 place-items-center lg:hidden', mobileNav && 'max-md:hidden')} aria-label="Open menu" onClick={() => setOpen(true)}><MenuIcon className="size-5" /></button>
            <button type="button" className="-ml-2 grid size-9 shrink-0 place-items-center rounded-md text-muted hover:bg-subtle hover:text-ink max-lg:hidden" aria-expanded={!narrow} aria-label={narrow ? 'Expand sidebar' : 'Collapse sidebar'} onClick={toggle}>{narrow ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}</button>
            <div className="min-w-0 flex-1">
              <Breadcrumb nav={nav} group={group} home={home} pathname={pathname} />
              <div className="truncate text-xs text-muted max-sm:font-medium max-sm:text-ink">{facility}</div>
            </div>
            <GlobalSearch key={pathname} />
            <SyncStatus />
            <select aria-label={t('Language')} className={clsx('control w-auto! border-rule! py-1!', !mobileNav && 'max-xl:hidden', mobileNav && 'max-md:pr-1!')} value={i18n.language} onChange={(e) => void changeLanguage(e.target.value as Language)}>
              {LANGUAGES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
            </select>
            {/* The bottom bar already has Alerts and Profile on phones. */}
            <div className={clsx('flex shrink-0 items-center gap-2 md:gap-3', mobileNav && 'max-md:hidden')}><BellLink to={`${home}/notifications`} /><ProfileMenu home={home} /></div>
          </header>
          <main id="main" className={clsx('mx-auto w-full max-w-[100rem] flex-1 p-4 md:p-6 xl:p-8', mobileNav && 'max-md:pb-24')}>
            {group && (
              <nav aria-label="Section" className="no-print mb-6 flex gap-1 overflow-x-auto border-b border-line">
                {group.tabs!.map(([to, label]) => (
                  <NavLink key={to} to={`${home}${to}`} className={({ isActive }) => clsx('-mb-px flex min-h-11 items-center border-b-2 px-3 whitespace-nowrap', isActive ? 'border-brand font-medium text-brand' : 'border-transparent text-muted hover:text-ink')}>{t(label)}</NavLink>
                ))}
              </nav>
            )}
            <Outlet />
          </main>
        </div>
      </div>
      {mobileNav && (
        <nav aria-label="Quick" className="no-print fixed inset-x-0 bottom-0 z-20 grid auto-cols-fr grid-flow-col border-t border-line bg-white md:hidden">
          {mobileNav.map(({ to, label, short, icon: Icon, end, tabs }) => (
            <NavLink key={to} to={`${home}${to}`} end={end} className={({ isActive }) => clsx('flex min-h-16 min-w-0 flex-col items-center justify-center gap-1 border-t-2 px-1 text-center text-xs leading-tight wrap-anywhere', isActive || tabs?.some(([tab]) => within(tab)) ? 'border-brand font-semibold text-brand' : 'border-transparent text-muted')}>
              <Icon className="size-5" strokeWidth={1.75} aria-hidden />{t(short ?? label)}
            </NavLink>
          ))}
        </nav>
      )}
    </div>
  )
}

function Breadcrumb({ nav, group, home, pathname }: { nav: NavItem[]; group?: NavItem; home: string; pathname: string }) {
  const { t } = useTranslation()
  const [part, id] = pathname.slice(home.length + 1).split('/')
  const tab = group?.tabs?.find(([to]) => to === `/${part}`)
  const item = group ?? nav.find((n) => n.to === `/${part}`)
  const trail: [string, string | null][] = [[nav[0].label, home]]
  if (part && item && item !== nav[0]) trail.push([item.label, `${home}${item.to}`])
  if (tab && tab[1] !== item?.label) trail.push([tab[1], `${home}${tab[0]}`])
  if (part === 'notifications' && !item) trail.push(['Notifications', null])
  if (id) trail.push([DETAIL[part] ?? 'Details', null])
  return (
    <nav aria-label="Breadcrumb" className="max-sm:hidden">
      <ol className="flex min-w-0 items-center gap-1 overflow-hidden whitespace-nowrap">
        {trail.map(([label, to], i) => {
          const last = i === trail.length - 1
          return (
            <li key={label} className={clsx('flex items-center gap-1', last ? 'truncate font-medium' : 'text-muted')} aria-current={last ? 'page' : undefined}>
              {i > 0 && <ChevronRight className="size-3 shrink-0 text-muted" aria-hidden />}
              {last || !to ? t(label) : <Link to={to} className="hover:text-ink hover:underline">{t(label)}</Link>}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

function GlobalSearch() {
  const { t } = useTranslation()
  const { user } = useSession()!
  const go = useNavigate()
  const [text, setText] = useState('')
  const target = ROLE_SEARCH[user.role]
  if (!target) return null
  return (
    <form role="search" className="relative w-56 max-lg:hidden" onSubmit={(e) => { e.preventDefault(); if (text.trim()) go(`${ROLE_HOME[user.role]}${target[0]}`, { state: { q: text.trim() } }) }}>
      <Search className="absolute top-3 left-3 size-4 text-muted" aria-hidden />
      <input type="search" className="control border-rule! pl-9!" aria-label={t(target[1])} placeholder={t(target[1])} value={text} onChange={(e) => setText(e.target.value)} />
    </form>
  )
}

function ProfileMenu({ home }: { home: string }) {
  const { t, i18n } = useTranslation()
  const { user } = useSession()!
  const go = useNavigate()
  const initials = user.name.replace(/^(Dr|Mr|Ms|Mrs)\.?\s+/, '').split(/\s+/).slice(0, 2).map((w) => w[0]).join('')
  const item = 'flex min-h-10 cursor-pointer items-center gap-2.5 rounded px-3 outline-none data-highlighted:bg-rose'
  return (
    <Menu.Root>
      <Menu.Trigger className="grid size-9 shrink-0 place-items-center rounded-md bg-rose max-md:size-11 font-heading text-xs font-semibold text-brand hover:bg-brand hover:text-white" aria-label={`Account: ${user.name}`}>{initials}</Menu.Trigger>
      <Menu.Portal>
        <Menu.Content align="end" sideOffset={8} className="appear z-50 w-60 rounded-md border border-line bg-white p-1 shadow-md">
          <div className="border-b border-line px-3 py-2.5"><div className="font-medium">{user.name}</div><div className="text-xs text-muted">{user.role_name}</div></div>
          <Menu.Label className="px-3 pt-2.5 pb-1 text-xs text-muted">{t('Language')}</Menu.Label>
          <Menu.RadioGroup value={i18n.language} onValueChange={(v) => void changeLanguage(v as Language)}>
            {LANGUAGES.map(([code, name]) => <Menu.RadioItem key={code} value={code} className={item}><span className="size-4"><Menu.ItemIndicator><Check className="size-4 text-brand" /></Menu.ItemIndicator></span>{name}</Menu.RadioItem>)}
          </Menu.RadioGroup>
          <Menu.Separator className="my-1 border-t border-line" />
          <Menu.Item className={item} onSelect={() => go(`${home}/settings`)}><Settings className="size-4 text-muted" aria-hidden />{t('Settings')}</Menu.Item>
          <Menu.Item className={item} onSelect={() => void signOut()}><LogOut className="size-4 text-muted" aria-hidden />{t('Sign out')}</Menu.Item>
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  )
}

function BellLink({ to }: { to: string }) {
  const { data } = useGet<{ unread: number; urgent: number }>('/notifications/unread-count', { refetchInterval: 20_000 })
  const unread = data?.unread ?? 0
  return (
    <Link to={to} className="relative grid size-9 shrink-0 max-md:size-11 place-items-center rounded-md hover:bg-subtle" aria-label={`Notifications, ${unread} unread${data?.urgent ? `, ${data.urgent} urgent` : ''}`}>
      <Bell className="size-[1.125rem]" strokeWidth={1.75} aria-hidden />
      {unread > 0 && <span className={clsx('absolute -top-0.5 -right-0.5 min-w-[1.125rem] rounded px-1 text-center text-[0.6875rem] leading-[1.125rem] font-semibold text-white tabular-nums', data?.urgent ? 'bg-bad' : 'bg-brand')}>{unread > 99 ? '99+' : unread}</span>}
    </Link>
  )
}

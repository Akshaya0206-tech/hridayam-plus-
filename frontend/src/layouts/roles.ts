import type { LucideIcon } from 'lucide-react'
import { lazy, type ComponentType, type LazyExoticComponent } from 'react'
import type { Role } from '../types'

/** `tabs` groups related pages under one menu item. The first tab is the item's own page. `section` starts a labelled group in the sidebar. */
export interface NavItem { to: string; label: string; icon: LucideIcon; end?: boolean; short?: string; section?: string; tabs?: [to: string, label: string][] }

/** Each role is an independent module under pages/. Redesign one without touching the others. */
export const ROLE_HOME: Record<Role, string> = {
  nurse: '/nurse', medical_officer: '/doctor', echo_doctor: '/echo', asha: '/asha', programme_officer: '/admin',
}
/** Where the search box in the top bar looks. Roles without one do not get a search box. */
export const ROLE_SEARCH: Partial<Record<Role, [path: string, placeholder: string]>> = {
  nurse: ['/patients', 'Search patients'], medical_officer: ['/patients', 'Search patients'], echo_doctor: ['/patients', 'Search patients'], programme_officer: ['/journeys', 'Search by screening ID'],
}
export const ROLE_APP: Record<Role, LazyExoticComponent<ComponentType>> = {
  nurse: lazy(() => import('../pages/nurse')),
  medical_officer: lazy(() => import('../pages/medical-officer')),
  echo_doctor: lazy(() => import('../pages/echo-doctor')),
  asha: lazy(() => import('../pages/asha-worker')),
  programme_officer: lazy(() => import('../pages/admin')),
}

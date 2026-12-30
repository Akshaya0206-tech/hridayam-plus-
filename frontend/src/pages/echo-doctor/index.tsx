import { CalendarDays, LayoutDashboard, Settings, Users } from 'lucide-react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AppLayout } from '../../layouts/AppLayout'
import type { NavItem } from '../../layouts/roles'
import type { ScreeningRow } from '../../types'
import { EchoResultsPage } from '../shared/EchoResultsPage'
import { NotificationsPage } from '../shared/NotificationsPage'
import { PatientPage, PatientsPage } from '../shared/RecordPages'
import { ReferralsPage } from '../shared/ReferralsPage'
import { SettingsPage } from '../shared/SettingsPage'
import { CalendarPage } from './CalendarPage'
import { EchoCapacity } from './EchoCapacity'
import { ExaminationPage } from './ExaminationPage'
import { EchoOverview } from './Overview'

const NAV: NavItem[] = [
  { to: '', label: 'Home', icon: LayoutDashboard, end: true },
  { to: '/calendar', label: 'Appointment Calendar', icon: CalendarDays, tabs: [['/calendar', 'Appointment Calendar'], ['/queue', 'Echo Queue'], ['/capacity', 'Capacity Management']] },
  { to: '/patients', label: 'Patient Records', icon: Users, section: 'Records', tabs: [['/patients', 'Patient Records'], ['/completed', 'Completed Examinations']] },
  { to: '/settings', label: 'Settings', section: 'Account', icon: Settings },
]
const link = (s: ScreeningRow) => `/echo/referrals/${s.referral_id}`

export default function EchoApp() {
  return (
    <Routes>
      <Route element={<AppLayout nav={NAV} />}>
        <Route index element={<EchoOverview />} />
        <Route path="queue" element={<ReferralsPage heading="Echo Queue" showFrom note="Sorted by clinician-approved priority, then target date. Targets are for stable patients and never replace emergency care." link={(r) => `/echo/referrals/${r.id}`} />} />
        <Route path="calendar" element={<CalendarPage />} />
        <Route path="patients" element={<PatientsPage link={link} />} />
        <Route path="patients/:id" element={<PatientPage link={link} />} />
        <Route path="referrals/:id" element={<ExaminationPage />} />
        <Route path="completed" element={<EchoResultsPage heading="Completed Examinations" link={(r) => `/echo/referrals/${r.id}`} />} />
        <Route path="capacity" element={<EchoCapacity />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/echo" replace />} />
      </Route>
    </Routes>
  )
}

import { Bell, CheckSquare, Home, UserRound, Users } from 'lucide-react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AppLayout } from '../../layouts/AppLayout'
import type { NavItem } from '../../layouts/roles'
import { NotificationsPage } from '../shared/NotificationsPage'
import { SettingsPage } from '../shared/SettingsPage'
import { AshaHome } from './Home'
import { MyPatients } from './MyPatients'
import { TaskList } from './TaskList'
import { TaskPage } from './TaskPage'

const NAV: NavItem[] = [
  { to: '', label: 'Home', icon: Home, end: true },
  { to: '/patients', label: 'My Patients', short: 'Patients', icon: Users },
  { to: '/tasks', label: 'Follow-up Tasks', short: 'Tasks', icon: CheckSquare, tabs: [['/tasks', 'Follow-up Tasks'], ['/upcoming', 'Upcoming Appointments'], ['/missed', 'Missed Appointments']] },
  { to: '/notifications', label: 'Notifications', short: 'Alerts', icon: Bell },
  { to: '/settings', label: 'Profile', icon: UserRound },
]

export default function AshaApp() {
  return (
    <Routes>
      <Route element={<AppLayout nav={NAV} mobileNav={NAV} />}>
        <Route index element={<AshaHome />} />
        <Route path="patients" element={<MyPatients />} />
        <Route path="upcoming" element={<TaskList heading="Upcoming Appointments" filter={(t) => t.kind === 'attend_echo' && t.status === 'open'} />} />
        <Route path="missed" element={<TaskList heading="Missed Appointments" filter={(t) => t.kind === 'missed_echo' && t.status === 'open'} />} />
        <Route path="tasks" element={<TaskList heading="Follow-up Tasks" withTabs />} />
        <Route path="tasks/:id" element={<TaskPage />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="settings" element={<SettingsPage heading="Profile" />} />
        <Route path="*" element={<Navigate to="/asha" replace />} />
      </Route>
    </Routes>
  )
}

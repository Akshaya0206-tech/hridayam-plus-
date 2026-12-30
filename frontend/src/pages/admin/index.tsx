import { BarChart3, Building2, FileDown, Gauge, LayoutDashboard, Settings, UserCog } from 'lucide-react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AppLayout } from '../../layouts/AppLayout'
import type { NavItem } from '../../layouts/roles'
import { NotificationsPage } from '../shared/NotificationsPage'
import { AiMonitoring } from './AiMonitoring'
import { AuditLogs } from './AuditLogs'
import { CapacityPage } from './CapacityPage'
import { CostPage } from './CostPage'
import { Districts, EchoFacilities, Phcs } from './Facilities'
import { JourneyPage, Journeys } from './Journeys'
import { ReferralPerformance } from './ReferralPerformance'
import { Reports } from './Reports'
import { ScreeningAnalytics } from './ScreeningAnalytics'
import { StateOverview } from './StateOverview'
import { AdminSettings } from './AdminSettings'
import { UsersPage } from './UsersPage'

const NAV: NavItem[] = [
  { to: '', label: 'Programme overview', icon: LayoutDashboard, end: true },
  { to: '/phcs', label: 'Facilities', icon: Building2, section: 'Operations', tabs: [['/phcs', 'PHC Management'], ['/echo-facilities', 'Echo Facilities'], ['/districts', 'District Management']] },
  { to: '/capacity', label: 'Capacity Management', icon: Gauge },
  { to: '/screening', label: 'Performance', icon: BarChart3, section: 'Insight', tabs: [['/screening', 'Screening Analytics'], ['/referrals', 'Referral Performance'], ['/ai-monitoring', 'AI Monitoring'], ['/costs', 'Cost Analysis'], ['/journeys', 'Patient Journeys']] },
  { to: '/users', label: 'User Management', section: 'Administration', icon: UserCog },
  { to: '/reports', label: 'Reports and Audit', icon: FileDown, tabs: [['/reports', 'Reports'], ['/audit', 'Audit Logs']] },
  { to: '/settings', label: 'Settings', icon: Settings },
]

export default function AdminApp() {
  return (
    <Routes>
      <Route element={<AppLayout nav={NAV} />}>
        <Route index element={<StateOverview />} />
        <Route path="districts" element={<Districts />} />
        <Route path="phcs" element={<Phcs />} />
        <Route path="echo-facilities" element={<EchoFacilities />} />
        <Route path="screening" element={<ScreeningAnalytics />} />
        <Route path="capacity" element={<CapacityPage />} />
        <Route path="referrals" element={<ReferralPerformance />} />
        <Route path="ai-monitoring" element={<AiMonitoring />} />
        <Route path="journeys" element={<Journeys />} />
        <Route path="journeys/:id" element={<JourneyPage />} />
        <Route path="costs" element={<CostPage />} />
        <Route path="users" element={<UsersPage />} />
        <Route path="audit" element={<AuditLogs />} />
        <Route path="reports" element={<Reports />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="settings" element={<AdminSettings />} />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Route>
    </Routes>
  )
}

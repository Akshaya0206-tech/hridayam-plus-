import { BookOpen, ClipboardCheck, Settings, Siren, Users } from 'lucide-react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AppLayout } from '../../layouts/AppLayout'
import type { NavItem } from '../../layouts/roles'
import type { ScreeningRow } from '../../types'
import { NotificationsPage } from '../shared/NotificationsPage'
import { PatientPage, PatientsPage } from '../shared/RecordPages'
import { ReferralsPage } from '../shared/ReferralsPage'
import { EchoResultsPage } from '../shared/EchoResultsPage'
import { SettingsPage } from '../shared/SettingsPage'
import { Emergencies } from './Emergencies'
import { GuidelineAssistant } from './GuidelineAssistant'
import { MyPatients } from './MyPatients'
import { ReviewPage } from './ReviewPage'

const NAV: NavItem[] = [
  { to: '', label: 'My Patients', icon: ClipboardCheck, end: true },
  { to: '/emergencies', label: 'Emergency Alerts', icon: Siren },
  { to: '/patients', label: 'Patient Records', icon: Users, section: 'Records', tabs: [['/patients', 'Patient Records'], ['/referrals', 'Referrals'], ['/results', 'Echo Results']] },
  { to: '/guidelines', label: 'Guideline Assistant', icon: BookOpen },
  { to: '/settings', label: 'Settings', section: 'Account', icon: Settings },
]
const link = (s: ScreeningRow) => `/doctor/review/${s.id}`

export default function DoctorApp() {
  return (
    <Routes>
      <Route element={<AppLayout nav={NAV} focus={/\/review\//} />}>
        <Route index element={<MyPatients />} />
        <Route path="review/:id" element={<ReviewPage />} />
        <Route path="emergencies" element={<Emergencies />} />
        <Route path="patients" element={<PatientsPage link={link} showAi />} />
        <Route path="patients/:id" element={<PatientPage link={link} showAi />} />
        <Route path="referrals" element={<ReferralsPage link={(r) => `/doctor/review/${r.screening_id}`} />} />
        <Route path="results" element={<EchoResultsPage link={(r) => `/doctor/review/${r.screening_id}`} />} />
        <Route path="guidelines" element={<GuidelineAssistant />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/doctor" replace />} />
      </Route>
    </Routes>
  )
}

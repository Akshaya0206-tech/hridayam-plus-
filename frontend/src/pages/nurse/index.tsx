import { LayoutDashboard, Plus, Settings, Users } from 'lucide-react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ScreeningList, PatientPage, PatientsPage } from '../shared/RecordPages'
import { NotificationsPage } from '../shared/NotificationsPage'
import { SettingsPage } from '../shared/SettingsPage'
import { AppLayout } from '../../layouts/AppLayout'
import type { NavItem } from '../../layouts/roles'
import { LinkButton } from '../../components/ui'
import type { ScreeningRow } from '../../types'
import { EcgRecordings } from './EcgRecordings'
import { NewScreening } from './NewScreening'
import { NurseOverview } from './Overview'
import { NurseScreening } from './ScreeningPage'

const NAV: NavItem[] = [
  { to: '', label: 'Home', icon: LayoutDashboard, end: true },
  { to: '/new', label: 'New Screening', icon: Plus },
  { to: '/patients', label: 'Patient Records', icon: Users, section: 'Records', tabs: [['/patients', 'Patient Records'], ['/history', 'Screening History'], ['/ecg', 'ECG Recordings']] },
  { to: '/settings', label: 'Settings', section: 'Account', icon: Settings },
]
const link = (s: ScreeningRow) => `/nurse/screenings/${s.id}`

export default function NurseApp() {
  const { t } = useTranslation()
  return (
    <Routes>
      <Route element={<AppLayout nav={NAV} />}>
        <Route index element={<NurseOverview />} />
        <Route path="new" element={<NewScreening />} />
        <Route path="screenings/:id" element={<NurseScreening />} />
        <Route path="patients" element={<PatientsPage link={link} />} />
        <Route path="patients/:id" element={<PatientPage link={link}>{(p) => <LinkButton to={`/nurse/new?patient=${p.id}`} icon={Plus}>New screening</LinkButton>}</PatientPage>} />
        <Route path="ecg" element={<EcgRecordings />} />
        <Route path="history" element={<ScreeningList heading={t('Screening History')} link={link} filters />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/nurse" replace />} />
      </Route>
    </Routes>
  )
}

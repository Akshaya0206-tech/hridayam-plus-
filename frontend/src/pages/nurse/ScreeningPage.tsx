import { useParams } from 'react-router-dom'
import { StatusBadge } from '../../components/badges'
import { Alert, Load, PageHeader } from '../../components/ui'
import { EcgPanel } from '../../features/ecg/EcgPanel'
import { ReferralCard } from '../../features/referrals/ReferralCard'
import { JourneyStrip, Timeline } from '../../features/screening/Journey'
import { EmergencyNote, PatientCard, ReviewsCard } from '../../features/screening/ScreeningFacts'
import { WithdrawButton } from '../../features/screening/Withdraw'
import { ScreeningWizard } from '../../features/screening/Wizard'
import { useGet } from '../../hooks'
import type { Screening } from '../../types'
import { IdentityButton } from './IdentityButton'

const IN_PROGRESS = ['draft', 'ineligible', 'eligible', 'ecg_recorded', 'repeat_ecg']

export function NurseScreening() {
  const { id } = useParams()
  const query = useGet<Screening>(`/screenings/${id}`, { refetchInterval: 20_000 })
  return (
    <Load query={query}>
      {(s) => (
        <>
          <PageHeader title={s.patient.name ?? 'Name not recorded'} note={<span className="flex flex-wrap items-center gap-x-4 gap-y-1"><span className="tabular-nums">{s.code}</span><StatusBadge status={s.status} label={s.status_label} /></span>}>
            <IdentityButton patient={s.patient} /><WithdrawButton s={s} />
          </PageHeader>
          <EmergencyNote s={s} />
          {IN_PROGRESS.includes(s.status) ? <div className="max-w-5xl"><ScreeningWizard key={s.id} s={s} /></div> : (
            <>
              <JourneyStrip stages={s.stages} statusLabel={s.status_label} />
              <div className="space-y-6">
                {s.status === 'referral_approved' && <Alert tone="warn" title="Book the Echo before the patient leaves" />}
                {s.status === 'awaiting_review' && <Alert tone="info" title={`With ${s.assigned_doctor?.name ?? 'the Medical Officer'}`}>Ask the patient to wait for the doctor's decision.</Alert>}
                <div className="grid items-start gap-6 xl:grid-cols-2">
                  <div className="space-y-6">
                    {s.referral && <ReferralCard referral={s.referral} screening={s} canBook={s.actions.includes('book') || s.actions.includes('reschedule')} allowWaitlist />}
                    <ReviewsCard s={s} />
                    <PatientCard s={s} />
                    <Timeline events={s.events} />
                  </div>
                  <EcgPanel ecgs={s.ecgs} />
                </div>
              </div>
            </>
          )}
        </>
      )}
    </Load>
  )
}

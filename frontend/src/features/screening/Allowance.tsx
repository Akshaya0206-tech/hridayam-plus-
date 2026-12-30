import { Alert } from '../../components/ui'
import { useGet } from '../../hooks'
import type { Allowance } from '../../types'

export function AllowanceNote({ screeningId }: { screeningId: string }) {
  const { data } = useGet<Allowance>(`/screenings/allowance?screening_id=${screeningId}`)
  if (!data) return null
  return (
    <Alert tone="info" title={`Additional high-risk screening today: ${data.remaining} of ${data.allowance} left`}>
      {data.note} {data.echo_facility && `Based on capacity at ${data.echo_facility}.`}
    </Alert>
  )
}

import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Button, Dialog } from '../../components/ui'
import { useAction } from '../../hooks'
import { api } from '../../services/api'
import type { Patient } from '../../types'
import { IdentityFields, identityBody, identitySchema, type IdentityValues } from './identity'

export function IdentityButton({ patient }: { patient: Patient }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>{patient.name ? 'Edit contact details' : 'Add name and contact'}</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Contact details"><Form patient={patient} onDone={() => setOpen(false)} /></Dialog>
    </>
  )
}

function Form({ patient, onDone }: { patient: Patient; onDone: () => void }) {
  const form = useForm<IdentityValues>({ resolver: zodResolver(identitySchema), defaultValues: {
    full_name: patient.name ?? '', phone: patient.phone ?? '', village: patient.village ?? '', preferred_language: patient.preferred_language ?? 'ta', np_ncd_id: patient.np_ncd_id ?? '' } })
  const save = useAction((v: IdentityValues) => api.put(`/patients/${patient.id}/identity`, identityBody(v)), { success: 'Contact details saved', onSuccess: onDone })
  return (
    <form className="space-y-4" noValidate onSubmit={form.handleSubmit((v) => save.mutate(v))}>
      <IdentityFields form={form} />
      <div className="flex justify-end"><Button type="submit" busy={save.isPending}>Save</Button></div>
    </form>
  )
}

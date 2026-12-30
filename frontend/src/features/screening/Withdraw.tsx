import { useState } from 'react'
import { Button, Dialog, Field } from '../../components/ui'
import { useAction } from '../../hooks'
import { api } from '../../services/api'
import type { Screening } from '../../types'

export function WithdrawButton({ s }: { s: Screening }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const withdraw = useAction(() => api.post(`/screenings/${s.id}/withdraw`, { reason: reason || null }), { success: 'Withdrawal recorded', onSuccess: () => setOpen(false) })
  if (!s.actions.includes('withdraw')) return null
  return (
    <>
      <Button variant="ghost" onClick={() => setOpen(true)}>Patient withdraws</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Record patient withdrawal">
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); withdraw.mutate() }}>
          <p>This ends the screening, releases any Echo appointment and stops follow-up tasks. Normal clinical care continues.</p>
          <Field label="Reason (optional)"><input className="control" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setOpen(false)}>Go back</Button><Button type="submit" variant="danger" busy={withdraw.isPending}>Record withdrawal</Button></div>
        </form>
      </Dialog>
    </>
  )
}

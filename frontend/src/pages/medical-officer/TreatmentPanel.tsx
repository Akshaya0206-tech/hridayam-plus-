import { zodResolver } from '@hookform/resolvers/zod'
import { useForm } from 'react-hook-form'
import { z } from 'zod'
import { Button, Card, Field } from '../../components/ui'
import { useAction } from '../../hooks'
import { api } from '../../services/api'
import type { Screening } from '../../types'
import { addDays, isoDate, today } from '../../utils/format'

const schema = z.object({
  treatment_started: z.enum(['yes', 'no'], 'Choose one'),
  plan: z.string().trim().min(5, 'Describe the plan or next action'),
  next_review_date: z.string().refine((v) => !v || v >= today(), 'Choose today or a later date'),
  request_asha_follow_up: z.boolean(),
})
type Values = z.infer<typeof schema>

export function TreatmentPanel({ s }: { s: Screening }) {
  const { register, handleSubmit, reset, formState: { errors } } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { plan: '', next_review_date: isoDate(addDays(new Date(), 7)), request_asha_follow_up: s.status === 'result_returned' } })
  const save = useAction((v: Values) => api.post(`/screenings/${s.id}/treatment`, { ...v, treatment_started: v.treatment_started === 'yes', next_review_date: v.next_review_date || null }), { success: 'Plan recorded', onSuccess: () => reset() })
  return (
    <Card title={s.status === 'follow_up' ? 'Add to treatment plan' : 'Record treatment plan or next action'} className={s.status === 'result_returned' ? 'border-t-2! border-t-brand!' : undefined}>
      <form className="space-y-4" noValidate onSubmit={handleSubmit((v) => save.mutate(v))}>
        <fieldset><legend className="mb-2 font-medium">Has treatment started?</legend>
          <div className="grid gap-2 @lg:grid-cols-2"><label className="choice"><input type="radio" value="yes" {...register('treatment_started')} />Yes, started</label><label className="choice"><input type="radio" value="no" {...register('treatment_started')} />No, other next action</label></div>
          {errors.treatment_started && <p className="mt-1 text-xs text-bad">{errors.treatment_started.message}</p>}
        </fieldset>
        <Field label="Plan or next action" required error={errors.plan?.message}><textarea className="control" rows={3} {...register('plan')} /></Field>
        <div className="grid items-end gap-4 @lg:grid-cols-2">
          <Field label="Next review date" error={errors.next_review_date?.message}><input type="date" className="control" {...register('next_review_date')} /></Field>
          <label className="choice"><input type="checkbox" {...register('request_asha_follow_up')} />Ask ASHA worker to follow up</label>
        </div>
        <div className="flex justify-end"><Button type="submit" busy={save.isPending}>Save plan</Button></div>
      </form>
    </Card>
  )
}

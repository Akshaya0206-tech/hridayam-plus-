import type { UseFormReturn } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { Field } from '../../components/ui'
import { LANGUAGES } from '../../locales'

export const identitySchema = z.object({
  full_name: z.string().trim().min(2, 'Enter the patient name').max(120),
  phone: z.string().trim().regex(/^([6-9]\d{9})?$/, 'Enter a 10-digit mobile number'),
  village: z.string().trim().max(120),
  preferred_language: z.enum(['en', 'ta', 'hi', 'te']),
  np_ncd_id: z.string().trim().max(40),
})
export type IdentityValues = z.infer<typeof identitySchema>
export const identityBody = (v: IdentityValues) => ({ ...v, phone: v.phone || null, village: v.village || null, np_ncd_id: v.np_ncd_id || null })

export function IdentityFields({ form: { register, formState: { errors } } }: { form: UseFormReturn<IdentityValues> }) {
  const { t } = useTranslation()
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label={t('Full name')} required error={errors.full_name?.message}><input className="control" autoComplete="off" {...register('full_name')} /></Field>
      <Field label={t('Mobile number')} error={errors.phone?.message}><input className="control" inputMode="numeric" autoComplete="off" {...register('phone')} /></Field>
      <Field label={t('Name of area')} error={errors.village?.message}><input className="control" autoComplete="off" placeholder="Type the name" {...register('village')} /></Field>
      <Field label="Reminder language"><select className="control" {...register('preferred_language')}>{LANGUAGES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></Field>
      <Field label="NP-NCD number, if available" error={errors.np_ncd_id?.message}><input className="control" autoComplete="off" {...register('np_ncd_id')} /></Field>
    </div>
  )
}

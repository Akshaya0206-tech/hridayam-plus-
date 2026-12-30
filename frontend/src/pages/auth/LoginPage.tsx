import { zodResolver } from '@hookform/resolvers/zod'
import { ChevronRight, Eye, EyeOff, LoaderCircle } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'
import { useQuery } from '@tanstack/react-query'
import { Disclaimer, Logo } from '../../components/Logo'
import { Alert, Button, Field, Tag } from '../../components/ui'
import { LANGUAGES, setLanguage } from '../../locales'
import { api } from '../../services/api'
import { demoSignIn, signIn } from '../../services/auth'
import type { Language } from '../../types'

const schema = z.object({
  identifier: z.string().trim().min(3, 'Enter your email or staff ID'),
  password: z.string().min(1, 'Enter your password'),
})

export function LoginPage() {
  const { t, i18n } = useTranslation()
  const [visible, setVisible] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [notice] = useState(() => sessionStorage.getItem('hp.notice'))
  const { register, handleSubmit, formState: { errors } } = useForm({ resolver: zodResolver(schema), defaultValues: { identifier: '', password: '' } })
  const demo = useQuery({
    queryKey: ['demo-accounts'], retry: false,
    queryFn: () => api.get<{ items: { email: string; role: string; role_name: string; name: string }[] }>('/auth/demo-accounts'),
  })
  const language = i18n.language as Language

  async function run(key: string, action: () => Promise<void>) {
    setBusy(key)
    setError(null)
    try {
      await action()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Sign in failed.')
      setBusy(null)
    }
  }
  const PasswordIcon = visible ? EyeOff : Eye

  return (
    <div className="flex min-h-dvh flex-col">
      <Disclaimer />
      <div className="grid flex-1 lg:grid-cols-[45fr_55fr]">
        <BrandPanel />
        <main className="flex flex-col px-5 py-5 sm:px-10">
          <div className="flex items-center justify-between gap-4 lg:justify-end">
            <span className="lg:hidden"><Logo /></span>
            <select aria-label={t('Language')} className="control w-auto!" value={language} onChange={(e) => setLanguage(e.target.value as Language)}>
              {LANGUAGES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
            </select>
          </div>
          <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-8">
            <h1 className="text-[1.75rem] leading-tight font-semibold tracking-tight">{t('Welcome back')}</h1>
            <p className="mt-1.5 mb-6 text-muted">{t('Sign in to your clinical workspace.')}</p>
            {(error || notice) && <Alert tone={error ? 'bad' : 'warn'} className="mb-4">{error ?? notice}</Alert>}
            <form className="space-y-4" noValidate onSubmit={handleSubmit((v) => run('form', () => signIn(v.identifier, v.password, language)))}>
              <Field label={t('Email or staff ID')} error={errors.identifier?.message}><input className="control min-h-11" autoComplete="username" autoCapitalize="none" {...register('identifier')} /></Field>
              <div className="relative">
                <Field label={t('Password')} error={errors.password?.message}><input className="control min-h-11 pr-12" type={visible ? 'text' : 'password'} autoComplete="current-password" {...register('password')} /></Field>
                <button type="button" className="absolute top-6 right-0 grid size-11 place-items-center text-muted hover:text-ink" aria-label={t(visible ? 'Hide password' : 'Show password')} onClick={() => setVisible(!visible)}><PasswordIcon className="size-4" aria-hidden /></button>
              </div>
              <Button type="submit" size="lg" className="w-full" busy={busy === 'form'} disabled={!!busy}>{t('Sign in')}</Button>
            </form>
            {!!demo.data?.items.length && (
              <section className="mt-8">
                <div className="mb-1 flex items-center justify-between"><h2 className="text-[0.9375rem] font-medium">{t('Demo accounts')}</h2><Tag>Development only</Tag></div>
                <ul className="divide-y divide-line border-y border-line">
                  {demo.data.items.map((a) => (
                    <li key={a.email}>
                      <button type="button" disabled={!!busy} onClick={() => run(a.email, () => demoSignIn(a.email, language))} className="flex min-h-11 w-full items-center justify-between gap-3 px-1 text-left hover:bg-rose disabled:opacity-50">
                        <span>{a.role_name}</span>{busy === a.email ? <LoaderCircle className="size-4 animate-spin text-brand" aria-hidden /> : <ChevronRight className="size-4 text-muted" aria-hidden />}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </main>
      </div>
    </div>
  )
}

/** One continuous heartbeat across the panel, on a plain clinical grid. */
function BrandPanel() {
  const lines = Array.from({ length: 12 }, (_, i) => i * 50)
  return (
    <section className="relative hidden flex-col justify-between overflow-hidden bg-brand p-10 text-white lg:flex xl:p-14">
      <svg className="absolute inset-0 size-full" viewBox="0 0 600 600" preserveAspectRatio="xMidYMid slice" aria-hidden>
        <g stroke="var(--color-white)" strokeOpacity="0.07">{lines.map((v) => <path key={v} d={`M0 ${v + 0.5}H600M${v + 0.5} 0V600`} />)}</g>
        <path d="M0 460H150l14-12 14 12h26l10 10 18-96 20 128 12-42h30l20-20 22 20H600" fill="none" stroke="var(--color-rose)" strokeOpacity="0.55" strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="relative">
        <div className="font-heading text-lg font-semibold">Hridayam Pulse</div>
        <div className="text-rose">Clinical Workspace</div>
      </div>
      <div className="relative mb-24 max-w-md">
        <h2 className="text-[2rem] leading-[1.2] font-semibold tracking-tight">Early screening. Timely referrals. Better cardiac care.</h2>
        <p className="mt-4 text-base leading-relaxed text-rose">A connected clinical workspace for AI-assisted cardiac screening and coordinated healthcare delivery.</p>
      </div>
      <p className="relative text-xs text-rose">AI flags. Doctor decides. Echo confirms. Treatment begins.<br />Developed by Team DADA</p>
    </section>
  )
}

import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { ArrowRight, ArrowLeft, Eye, EyeOff, Mail, LockKeyhole, ShieldCheck } from 'lucide-react'
import { Field, FieldLabel, FieldError, FieldGroup } from '@/components/ui/field'
import {
  InputGroup,
  InputGroupInput,
  InputGroupAddon,
  InputGroupButton,
} from '@/components/ui/input-group'
import { Button } from '@/components/ui/button'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Spinner } from '@/components/ui/spinner'
import { Brand, Language } from '@/components/brand'
import { AccessError, errorCode } from '../domain/access'
import type { Credentials, Role } from '../domain/access'
import type { StaffServices } from '../application/staff-services'
import type { PasswordSetup } from '../application/ports'

type Mode = 'login' | 'forgot' | 'reset' | 'invite'
export type DemoAccount = Credentials & { role: Role }
type Props = {
  mode: Mode
  token: string
  passwordSetup?: PasswordSetup
  services: StaffServices | null
  onLogin: () => void
  demoAccounts?: DemoAccount[]
}
const heading = { login: 'welcome', forgot: 'forgot', invite: 'invite', reset: 'reset' }
const subtitle = {
  login: 'intro',
  forgot: 'recoverInfo',
  invite: 'weakPassword',
  reset: 'weakPassword',
}

export function AuthPage({ mode, token, services, onLogin, demoAccounts, passwordSetup }: Props) {
  const { t } = useTranslation()
  const [show, setShow] = useState(false)
  const [message, setMessage] = useState('')
  const [success, setSuccess] = useState(false)
  const isNew = mode === 'reset' || mode === 'invite'
  const isForgot = mode === 'forgot'
  const setup =
    isNew && !token && passwordSetup?.purpose === (mode === 'invite' ? 'invite' : 'recovery')
      ? passwordSetup
      : undefined
  const missingToken = isNew && !token && !setup
  const schema = z.object({
    email: isNew ? z.string() : z.string().trim().pipe(z.email('invalidEmail')),
    password: isForgot
      ? z.string()
      : z.string().min(isNew ? 12 : 1, isNew ? 'weakPassword' : 'passHint'),
  })
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    reset,
  } = useForm({ resolver: zodResolver(schema), defaultValues: { email: '', password: '' } })
  const submit = handleSubmit(async (data) => {
    setMessage('')
    try {
      if (!services) throw new AccessError('setup')
      if (isForgot) await services.requestRecovery(data.email)
      else if (setup) await setup.submit(data.password)
      else if (isNew)
        await services.setPassword(mode === 'reset' ? 'recovery' : 'invite', token, data.password)
      else {
        await services.signIn(data)
        onLogin()
        return
      }
      reset()
      setSuccess(true)
    } catch (error) {
      setMessage(errorCode(error))
      if (errorCode(error) === 'inactive') onLogin()
    }
  })
  return (
    <main className="auth-shell">
      <section className="auth-side">
        <header>
          <Brand />
          <Language />
        </header>
        <div className="auth-body">
          <h1>{t(heading[mode])}</h1>
          {setup && <p>{setup.email}</p>}
          <p className="subtitle">
            {t(demoAccounts && mode === 'login' ? 'demoIntro' : subtitle[mode])}
          </p>
          {import.meta.env.DEV && demoAccounts && mode === 'login' && (
            <div className="demo-roles">
              {demoAccounts.map(({ role, email, password }) => (
                <Button
                  key={role}
                  variant="outline"
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => {
                    reset({ email, password })
                    void submit()
                  }}
                >
                  {t(role)}
                </Button>
              ))}
            </div>
          )}
          {success || missingToken ? (
            <Alert role="status">
              <AlertDescription>
                {t(missingToken ? 'invalidLink' : isForgot ? 'sent' : 'updated')}
              </AlertDescription>
            </Alert>
          ) : (
            <form noValidate onSubmit={submit}>
              <FieldGroup>
                {!isNew && (
                  <Field data-invalid={!!errors.email}>
                    <FieldLabel htmlFor="email">{t('email')}</FieldLabel>
                    <InputGroup>
                      <InputGroupAddon>
                        <Mail aria-hidden />
                      </InputGroupAddon>
                      <InputGroupInput
                        type="email"
                        id="email"
                        autoComplete="username"
                        placeholder={t('emailHint')}
                        {...register('email')}
                        aria-invalid={!!errors.email}
                        aria-describedby={errors.email ? 'email-error' : undefined}
                      />
                    </InputGroup>
                    {errors.email && <FieldError id="email-error">{t('invalidEmail')}</FieldError>}
                  </Field>
                )}
                {!isForgot && (
                  <Field data-invalid={!!errors.password}>
                    <div className="field-heading">
                      <FieldLabel htmlFor="password">
                        {t(isNew ? 'newPassword' : 'password')}
                      </FieldLabel>
                      {!isNew && !demoAccounts && <Link to="/forgot-password">{t('forgot')}</Link>}
                    </div>
                    <InputGroup>
                      <InputGroupAddon>
                        <LockKeyhole aria-hidden />
                      </InputGroupAddon>
                      <InputGroupInput
                        id="password"
                        type={show ? 'text' : 'password'}
                        autoComplete={isNew ? 'new-password' : 'current-password'}
                        placeholder={t('passHint')}
                        {...register('password')}
                        aria-invalid={!!errors.password}
                        aria-describedby={errors.password ? 'pass-error' : undefined}
                      />
                      <InputGroupAddon align="inline-end">
                        <InputGroupButton
                          type="button"
                          size="icon-sm"
                          onClick={() => setShow(!show)}
                          aria-label={t(show ? 'hide' : 'show')}
                        >
                          {show ? <EyeOff /> : <Eye />}
                        </InputGroupButton>
                      </InputGroupAddon>
                    </InputGroup>
                    {errors.password && (
                      <FieldError id="pass-error">
                        {t(isNew ? 'weakPassword' : 'passHint')}
                      </FieldError>
                    )}
                  </Field>
                )}
                {message && (
                  <Alert variant="destructive">
                    <AlertDescription>{t(message)}</AlertDescription>
                  </Alert>
                )}
                <Button size="lg" disabled={isSubmitting} type="submit">
                  {t(isForgot ? 'send' : mode)}
                  {isSubmitting ? <Spinner /> : <ArrowRight data-icon="inline-end" />}
                </Button>
              </FieldGroup>
            </form>
          )}
          {mode !== 'login' && (
            <Link className="back" to="/login">
              <ArrowLeft size={17} />
              {t('back')}
            </Link>
          )}
        </div>
        <footer>
          <ShieldCheck size={17} aria-hidden />
          {t('staff')}
        </footer>
      </section>
      <div className="landscape" aria-hidden="true" />
    </main>
  )
}

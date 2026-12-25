import { lazy, Suspense, useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { AuthPage, type DemoAccount } from '@/features/auth/presentation/auth-page'
import type { StaffServices } from '@/features/auth/application/staff-services'
import type { PasswordSetup } from '@/features/auth/application/ports'
import { errorCode } from '@/features/auth/domain/access'
import { Spinner } from '@/components/ui/spinner'
import { Button } from '@/components/ui/button'
import { Brand, Language } from '@/components/brand'
import type { DemoStore } from '@/features/workspace/application/operations'
import type { WorkspacePort } from '@/features/workspace/application/workspace-port'
const CloudWorkspace = lazy(() => import('@/features/workspace/presentation/cloud-workspace'))
const DemoWorkspace = import.meta.env.DEV
  ? lazy(() => import('@/features/workspace/presentation/staff-workspace'))
  : null

const WorkspacePage = lazy(() => import('@/features/auth/presentation/workspace-page'))
const publicPages = {
  '/login': 'login',
  '/forgot-password': 'forgot',
  '/reset-password': 'reset',
  '/accept-invite': 'invite',
} as const
export function App({
  services,
  operations,
  passwordSetup,
  demoAccounts,
  preview,
}: {
  services: StaffServices | null
  operations?: WorkspacePort
  passwordSetup?: PasswordSetup
  demoAccounts?: DemoAccount[]
  preview?: DemoStore
}) {
  const { pathname, hash } = useLocation()
  const navigate = useNavigate()
  const query = useQueryClient()
  const { t, i18n } = useTranslation()
  const [logoutFailed, setLogoutFailed] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const mode = Object.hasOwn(publicPages, pathname)
    ? publicPages[pathname as keyof typeof publicPages]
    : undefined
  const isLink = mode === 'reset' || mode === 'invite'
  const [link, setLink] = useState({ path: '', token: '' })
  useEffect(() => {
    if (!isLink) {
      setLink({ path: '', token: '' })
      return
    }
    if (hash) {
      const token = new URLSearchParams(hash.slice(1)).get('token_hash') ?? ''
      setLink({ path: pathname, token })
      navigate(pathname, { replace: true })
    }
  }, [hash, pathname, isLink, navigate])
  const token = link.path === pathname ? link.token : ''
  const session = useQuery({
    queryKey: ['staff'],
    enabled: !!services && !isLink && !logoutFailed && !signingOut,
    queryFn: () => services!.restore(),
    retry: false,
    staleTime: 0,
    refetchInterval: 30000,
  })
  const profile = session.data?.user
  useEffect(() => {
    if (profile?.language) void i18n.changeLanguage(profile.language)
  }, [profile?.id, profile?.language, i18n])
  useEffect(
    () =>
      services?.onChange(() => {
        query.removeQueries({ queryKey: ['operations'] })
        query.removeQueries({ queryKey: ['directory'] })
        void query.resetQueries({ queryKey: ['staff'] })
      }),
    [services, query],
  )
  useEffect(() => {
    if (session.isError || !session.data) query.removeQueries({ queryKey: ['directory'] })
  }, [session.isError, session.data, query])
  async function logout() {
    setSigningOut(true)
    query.clear()
    try {
      await services?.signOut()
      query.clear()
      setLogoutFailed(false)
      navigate('/login', { replace: true })
    } catch {
      setLogoutFailed(true)
    } finally {
      setSigningOut(false)
    }
  }
  const loading = (
    <div className="center" role="status">
      <Spinner />
      {t('loading')}
    </div>
  )
  if (signingOut || (!isLink && services && session.isPending && !logoutFailed)) return loading
  if (logoutFailed || (!isLink && services && session.isError)) {
    return (
      <main className="center">
        <Brand />
        <Language />
        <p role="alert">{t(logoutFailed ? 'unavailable' : errorCode(session.error))}</p>
        {!logoutFailed && <Button onClick={() => session.refetch()}>{t('retry')}</Button>}
        <Button variant="outline" onClick={logout}>
          {t('logout')}
        </Button>
      </main>
    )
  }
  if (isLink || !services || !session.data) {
    if (!mode) return <Navigate to="/login" replace />
    return (
      <AuthPage
        key={mode + (token ? '-ready' : '')}
        token={token}
        passwordSetup={passwordSetup}
        mode={mode}
        demoAccounts={demoAccounts}
        services={services}
        onLogin={() => {
          void query.resetQueries({ queryKey: ['staff'] })
          navigate('/', { replace: true })
        }}
      />
    )
  }
  return (
    <Suspense fallback={loading}>
      {operations ? (
        <CloudWorkspace
          key={session.data.user.id}
          port={operations}
          session={session.data}
          services={services}
          logout={logout}
        />
      ) : DemoWorkspace && preview && demoAccounts ? (
        <DemoWorkspace
          key={session.data.user.id}
          session={session.data}
          services={services}
          store={preview}
          accounts={demoAccounts}
          logout={logout}
        />
      ) : (
        <WorkspacePage
          key={session.data.user.id}
          services={services}
          session={session.data}
          logout={logout}
        />
      )}
    </Suspense>
  )
}

import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Brand, Language } from '@/components/brand'
import type { StaffServices, Session } from '@/features/auth/application/staff-services'
import { workspaceKey } from '@/features/auth/domain/access'
import type { WorkspacePort } from '../application/workspace-port'
import StaffWorkspace from './staff-workspace'

type Props = { port: WorkspacePort; session: Session; logout: () => void; services: StaffServices }

export default function CloudWorkspace({ port, session, logout, services }: Props) {
  const { t } = useTranslation()
  const [key, setKey] = useState('')
  const scope =
    session.workspaces.length === 1
      ? session.workspaces[0]
      : session.workspaces.find((w) => workspaceKey(w) === key)
  const query = useQuery({
    queryKey: ['operations', session.user.id, scope?.tenantId, scope?.role],
    enabled: !!scope,
    queryFn: async () => {
      const data = await port.read(scope!.tenantId)
      if (
        data.role !== scope!.role ||
        (scope!.tenantId && data.companies[0]?.id !== scope!.tenantId)
      )
        throw new Error('Access denied')
      return data
    },
    refetchInterval: 30000,
    retry: false,
    gcTime: 0,
  })
  if (!scope)
    return (
      <main className="center">
        <Brand />
        <Language />
        <h1>{t('workspace')}</h1>
        {session.workspaces.map((w) => (
          <Button key={workspaceKey(w)} onClick={() => setKey(workspaceKey(w))}>
            {w.name}
          </Button>
        ))}
        <Button variant="outline" onClick={logout}>
          {t('logout')}
        </Button>
      </main>
    )
  if (query.isError)
    return (
      <main className="center">
        <Brand />
        <p role="alert">{t('unavailable')}</p>
        <Button onClick={() => query.refetch()}>{t('retry')}</Button>
        <Button onClick={logout}>{t('logout')}</Button>
      </main>
    )
  if (!query.data)
    return (
      <main className="center" role="status">
        {t('loading')}
      </main>
    )
  return (
    <StaffWorkspace
      key={workspaceKey(scope)}
      accounts={[]}
      services={services}
      logout={logout}
      session={{ ...session, workspaces: [scope] }}
      cloud={{
        book: query.data,
        port,
        tenant: scope.tenantId,
        refresh: async () => {
          await query.refetch({ cancelRefetch: true, throwOnError: true })
        },
        choose: session.workspaces.length > 1 ? () => setKey('') : undefined,
      }}
    />
  )
}

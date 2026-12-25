import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { LogOut, Search, ChevronRight, ChevronLeft, Building2, Users } from 'lucide-react'
import { Brand, Language } from '@/components/brand'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import { InputGroup, InputGroupInput, InputGroupAddon } from '@/components/ui/input-group'
import { ROLES, workspaceKey } from '../domain/access'
import { PAGE_SIZE } from '../application/staff-services'
import { CompanyForm } from '@/features/tenants/presentation/company-form'
import type { Session, StaffServices } from '../application/staff-services'

const pages = {
  [ROLES.platform]: { path: '/admin/tenants', title: 'companies' },
  [ROLES.owner]: { path: '/admin/customers', title: 'customers' },
  [ROLES.collector]: { path: '/admin/assigned', title: 'assigned' },
}
type Props = { services: StaffServices; session: Session; logout: () => void }
export default function WorkspacePage({ services, session, logout }: Props) {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const client = useQueryClient()
  const [selected, select] = useState('')
  const [saveFailed, setSaveFailed] = useState(false)
  const { workspaces, user } = session
  const current =
    workspaces.length === 1 ? workspaces[0] : workspaces.find((w) => workspaceKey(w) === selected)
  function switchTo(key: string) {
    client.removeQueries({ queryKey: ['directory'] })
    select(key)
    navigate('/', { replace: true })
  }
  if (!current)
    return (
      <main className="center">
        <Brand />
        <Language />
        <h1>{t('workspace')}</h1>
        {workspaces.map((w) => (
          <Button key={workspaceKey(w)} onClick={() => switchTo(workspaceKey(w))}>
            {w.name}
          </Button>
        ))}
        <Button variant="outline" onClick={logout}>
          {t('logout')}
        </Button>
      </main>
    )
  const page = pages[current.role]
  if (pathname === '/' || pathname === '/login' || pathname === '/forgot-password')
    return <Navigate to={page.path} replace />
  const Icon = current.role === ROLES.platform ? Building2 : Users
  return (
    <div className="workspace">
      <aside>
        <Brand />
        <nav>
          <Button
            aria-current={pathname === page.path ? 'page' : undefined}
            onClick={() => navigate(page.path)}
          >
            <Icon data-icon="inline-start" />
            {t(page.title)}
          </Button>
        </nav>
        <div className="account">
          <strong>{user.name}</strong>
          <p>{t(current.role)}</p>
        </div>
        <Button variant="ghost" onClick={logout}>
          <LogOut data-icon="inline-start" />
          {t('logout')}
        </Button>
      </aside>
      <main>
        <header>
          {workspaces.length === 1 ? (
            <strong>{current.name}</strong>
          ) : (
            <select
              aria-label={t('workspace')}
              value={selected}
              onChange={(e) => switchTo(e.target.value)}
            >
              {workspaces.map((w) => (
                <option value={workspaceKey(w)} key={workspaceKey(w)}>
                  {w.name}
                </option>
              ))}
            </select>
          )}
          <Language
            save={(lng) => {
              setSaveFailed(false)
              void services
                .saveLanguage(lng, user.id)
                .then(() => client.invalidateQueries({ queryKey: ['staff'] }))
                .catch(() => setSaveFailed(true))
            }}
          />
        </header>
        {saveFailed && <p role="alert">{t('unavailable')}</p>}
        {pathname === page.path ? (
          <Directory
            key={workspaceKey(current)}
            services={services}
            session={session}
            scope={workspaceKey(current)}
            title={page.title}
          />
        ) : (
          <p role="alert">{t('denied')}</p>
        )}
      </main>
    </div>
  )
}

function Directory({
  services,
  session,
  scope,
  title,
}: Pick<Props, 'services' | 'session'> & { scope: string; title: string }) {
  const { t } = useTranslation()
  const [page, setPage] = useState(0)
  const [search, setSearch] = useState('')
  const client = useQueryClient()
  const create = services.createCompany
  const { data, isPending, isError, refetch } = useQuery({
    queryKey: ['directory', session.user.id, scope, title, page, search],
    queryFn: () => services.records(session, scope, page, search),
    refetchInterval: 30000,
  })
  return (
    <section>
      <div className="directory-heading">
        <h1>{t(title)}</h1>
        {scope === ROLES.platform && create && (
          <CompanyForm
            create={(name) => create(session, name)}
            onCreated={(name) => {
              setPage(0)
              setSearch(name)
              void client.invalidateQueries({ queryKey: ['directory', session.user.id, scope] })
            }}
          />
        )}
      </div>
      <InputGroup>
        <InputGroupAddon>
          <Search />
        </InputGroupAddon>
        <InputGroupInput
          type="search"
          value={search}
          aria-label={t('search')}
          placeholder={t('search')}
          onChange={(e) => {
            setSearch(e.target.value)
            setPage(0)
          }}
        />
      </InputGroup>
      {isPending ? (
        <div role="status">
          <Spinner />
          {t('loading')}
        </div>
      ) : isError ? (
        <p role="alert">
          {t('unavailable')} <Button onClick={() => refetch()}>{t('retry')}</Button>
        </p>
      ) : !data.items.length ? (
        <p role="status">{t('empty')}</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>{t('name')}</th>
              <th>{t(scope === ROLES.platform ? 'status' : 'code')}</th>
            </tr>
          </thead>
          <tbody>
            {data.items.map((item) => (
              <tr key={item.id}>
                <td>{item.name}</td>
                <td>{item.code ?? t(item.active ? 'active' : 'suspended')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {data && (page > 0 || data.total > PAGE_SIZE) && (
        <div className="pagination">
          <Button
            variant="outline"
            aria-label={t('previous')}
            disabled={!page}
            onClick={() => setPage(page - 1)}
          >
            <ChevronLeft />
          </Button>
          {page + 1} / {Math.ceil(data.total / PAGE_SIZE)}
          <Button
            variant="outline"
            aria-label={t('next')}
            disabled={(page + 1) * PAGE_SIZE >= data.total}
            onClick={() => setPage(page + 1)}
          >
            <ChevronRight />
          </Button>
        </div>
      )}
    </section>
  )
}

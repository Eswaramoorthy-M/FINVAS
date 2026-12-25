import { useRef, useState, useEffect } from 'react'
import { Navigate, NavLink, useLocation, useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import {
  Banknote,
  LayoutDashboard,
  Users,
  UserRoundCog,
  BookOpen,
  Wallet,
  HandCoins,
  ReceiptText,
  ChartNoAxesCombined,
  Settings2,
  History,
  Building2,
  Menu,
  LogOut,
  X,
  CalendarDays,
  ArrowLeftRight,
  ChevronDown,
  ShieldCheck,
  AlarmClock,
  Layers3,
  Repeat2,
  ListChecks,
  NotebookTabs,
  Bell,
} from 'lucide-react'
import { Brand, Language } from '@/components/brand'
import { Button } from '@/components/ui/button'
import type { DemoAccount } from '@/features/auth/presentation/auth-page'
import type { StaffServices, Session } from '@/features/auth/application/staff-services'
import { ROLES } from '@/features/auth/domain/access'
import { COLLECTOR, HOME, OWNER, position, today } from '../domain/book'
import { canEnter, companyTotals, visibleBook } from '../application/operations'
import type { DemoStore } from '../application/operations'
import type { InvitationIssue, WorkspacePort, WorkspaceData } from '../application/workspace-port'
import { Workspace, useDesk } from './context'
import type { Popup, WorkspaceContext } from './context'
import { Avatar, Dialog, dateLabel, copy } from './ui'
import { Dashboard } from './dashboard'
import { Administration, AdminForms } from './administration'
import { Lending, LoanForms } from './lending'
import { Collections, CollectionForms } from './collections'
import { Irrupu, IrrupuForms } from './irrupu'
import { Reports } from './reports'
import './workspace.css'

const invitationMessages: Record<InvitationIssue, string> = {
  rate_limited: 'Email rate limit exceeded (429). Wait before resending this invitation.',
  restricted:
    'The email service does not allow this recipient. Ask the administrator to check SMTP settings.',
  invalid_email: 'The email service rejected this address. Check the address and try again.',
  provider:
    'The email service could not send the invitation. Ask the administrator to check the mail logs.',
  session: 'Your session expired. Sign in again before resending.',
  denied: 'You cannot send this invitation. Refresh and check your access.',
  network: 'Connection lost. Check whether the email arrived before resending.',
  unknown: 'Email delivery could not be confirmed. Check the inbox before resending.',
}

const pages = {
  dashboard: ['Dashboard', LayoutDashboard],
  tenants: ['Companies', Building2],
  owners: ['Company owners', UserRoundCog],
  staff: ['Staff & assignments', UserRoundCog],
  customers: ['Customers', Users],
  assigned: ['Assigned customers', Users],
  products: ['Loan products', Layers3],
  loans: ['Loans', BookOpen],
  schedule: ['Schedules', CalendarDays],
  disbursements: ['Disbursements', Wallet],
  collections: ['Collections', HandCoins],
  overdue: ['Overdue', AlarmClock],
  irrupu: ['Irrupu', Banknote],
  payments: ['Payments & receipts', ReceiptText],
  corrections: ['Corrections', Repeat2],
  ledger: ['Ledger', NotebookTabs],
  reports: ['Reports', ChartNoAxesCombined],
  audit: ['Audit log', History],
  settings: ['Settings', Settings2],
} as const
type Page = keyof typeof pages
type Group = [string, Page[]]
const platformGroups: Group[] = [
  ['Overview', ['dashboard', 'tenants', 'owners']],
  ['Insights', ['reports', 'audit', 'settings']],
]
const ownerGroups: Group[] = [
  ['Overview', ['dashboard', 'customers', 'staff']],
  ['Lending', ['products', 'loans', 'disbursements', 'schedule']],
  ['Repayments', ['collections', 'irrupu', 'overdue', 'payments', 'corrections']],
  ['Insights', ['ledger', 'reports', 'audit', 'settings']],
]
const collectorGroups: Group[] = [
  ['Overview', ['dashboard', 'assigned', 'loans', 'schedule']],
  ['Repayments', ['collections', 'irrupu', 'overdue', 'payments', 'corrections']],
  ['Insights', ['reports', 'settings']],
]
type Props = {
  store?: DemoStore
  cloud?: {
    book: WorkspaceData
    port: WorkspacePort
    tenant: string | null
    refresh: () => Promise<void>
    choose?(): void
  }
  accounts: DemoAccount[]
  logout: () => void
  session: Session
  services: StaffServices
}
export default function StaffWorkspace({
  store,
  accounts,
  logout,
  session,
  services,
  cloud,
}: Props) {
  const [local, setBook] = useState(() => store?.read())
  const book = cloud?.book ?? local!
  const [saving, setSaving] = useState(false)
  const [saveError, setError] = useState('')
  const retry = useRef({ body: '', key: '' })
  const [popup, setPopup] = useState<Popup | null>(null)
  const [message, notice] = useState('')
  const [drawer, showDrawer] = useState(false)
  const [switching, setSwitching] = useState(false)
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const role = session.workspaces[0]!.role
  const owner = role === ROLES.owner,
    platform = role === ROLES.platform,
    collector = role === ROLES.collector
  const day = cloud?.book.day ?? today()
  const actor = session.user.name
  const saveLanguage = (language: string) =>
    void services.saveLanguage(language, session.user.id).catch(() => notice('Try again'))
  const agent = cloud?.book.agent ?? (collector ? COLLECTOR : OWNER)
  const path = pathname.split('/')[2] ?? ''
  const data = cloud ? book : visibleBook(book, role)
  if (platform && !cloud) data.companies = companyTotals(book, day)
  const company = cloud ? data.companies[0]! : data.companies.find((c) => c.id === HOME)!
  const positions = data.loans.map((l) => position(data, l, day))
  const groups = platform ? platformGroups : owner ? ownerGroups : collectorGroups
  const allowed = groups.some(([, list]) => list.some((k) => k === path))
  const person = (id: string) =>
    id === OWNER ? company?.owner || actor : (data.staff.find((s) => s.id === id)?.name ?? '—')
  const pending = data.payments.filter(
    (p) => p.status === 'Requested' && (owner || p.agent === agent),
  ).length
  const open = (kind: string, id?: string) => {
    setError('')
    setPopup({ kind, id })
  }
  const close = () => {
    setError('')
    setPopup(null)
  }
  const go = (dest: string) => {
    close()
    showDrawer(false)
    navigate('/admin/' + dest)
  }
  const touched = useRef(false)
  useEffect(() => {
    if (!cloud) touched.current = false
  }, [local, cloud])
  useEffect(() => {
    if (message) {
      const timer = setTimeout(() => notice(''), 3200)
      return () => clearTimeout(timer)
    }
  }, [message])
  useEffect(() => {
    setPopup(null)
    showDrawer(false)
    window.scrollTo(0, 0)
  }, [pathname])
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') showDrawer(false)
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])
  const change: WorkspaceContext['change'] = (action, detail, mutate, command) => {
    if (touched.current) return false
    if (cloud) {
      touched.current = true
      setSaving(true)
      setError('')
      const body = JSON.stringify(command)
      if (retry.current.body !== body) retry.current = { body, key: crypto.randomUUID() }
      void cloud.port
        .execute(cloud.tenant, command, retry.current.key)
        .then(async (result) => {
          await cloud.refresh()
          retry.current = { body: '', key: '' }
          close()
          if (result.id && ['draft', 'approve', 'cancel', 'issue', 'visit'].includes(command.op))
            open('loan', result.id)
          if (result.id && ['collect', 'request', 'reverse', 'decline'].includes(command.op))
            open('receipt', result.id)
          if (result.delivery === 'pending') setPopup({ kind: 'delivery', issue: result.issue })
          notice(
            result.delivery === 'sent'
              ? 'Invitation sent'
              : result.delivery === 'existing'
                ? 'Existing user can sign in'
                : result.delivery === 'pending'
                  ? 'Invitation pending'
                  : action,
          )
        })
        .catch((e: unknown) => {
          const message = e instanceof Error ? e.message : 'Try again'
          if (popup) setError(message)
          else notice(message)
        })
        .finally(() => {
          touched.current = false
          setSaving(false)
        })
      return false
    }
    if (!store || !canEnter(book, role)) return false
    try {
      const next = structuredClone(book)
      mutate(next)
      next.events.unshift({ at: new Date().toISOString(), actor, action, detail, platform })
      store.write(next)
      touched.current = true
      setBook(next)
      close()
      notice(action)
      return true
    } catch (error) {
      notice(error instanceof Error ? error.message : 'Try again')
      return false
    }
  }
  function reset() {
    if (!store) return
    setBook(store.reset())
    go('dashboard')
    notice('Demo reset')
  }
  async function switchRole(account: DemoAccount) {
    setSwitching(true)
    await services.signOut()
    await services.signIn({ email: account.email, password: account.password })
    window.location.replace('/admin/dashboard')
  }
  if (switching) return <main className="center">{t('loading')}</main>
  if (!cloud && !canEnter(book, role))
    return (
      <main className="center">
        <Brand />
        <p>{t('inactive')}</p>
        <Button onClick={logout}>{t('logout')}</Button>
      </main>
    )
  if (!path || pathname === '/login' || pathname === '/forgot-password')
    return <Navigate replace to="/admin/dashboard" />
  return (
    <Workspace.Provider
      value={{
        remote: cloud?.port,
        saving,
        saveError,
        data,
        day,
        role,
        owner,
        platform,
        collector,
        actor,
        agent,
        company,
        positions,
        path,
        popup,
        open,
        close,
        go,
        change,
        reset,
        notice,
        person,
        saveLanguage,
      }}
    >
      <div className="fv">
        {drawer && (
          <button
            aria-label={copy('Close')}
            className="curtain"
            onClick={() => showDrawer(false)}
          />
        )}
        <aside className={'rail ' + (drawer ? 'revealed' : '')}>
          <div className="rail-logo">
            <Brand />
            <button className="mobile" onClick={() => showDrawer(false)} aria-label={copy('Close')}>
              <X />
            </button>
          </div>
          <nav>
            {groups.map(([name, links]) => (
              <div key={name}>
                <small>{copy(name)}</small>
                {links.map((key) => {
                  const [label, Icon] = pages[key]
                  const count =
                    key === 'corrections'
                      ? pending
                      : key === 'overdue'
                        ? positions.filter((p) => p.loan.issued && p.overdue).length
                        : 0
                  return (
                    <NavLink to={'/admin/' + key} key={key} onClick={() => showDrawer(false)}>
                      <Icon />
                      {copy(label)}
                      {count > 0 && <em>{count}</em>}
                    </NavLink>
                  )
                })}
              </div>
            ))}
          </nav>
          <div className="account-row">
            <Avatar name={actor} />
            <div>
              <b>{actor}</b>
              <small>{t(role)}</small>
            </div>
            <button onClick={logout} aria-label={t('logout')} title={t('logout')}>
              <LogOut />
            </button>
          </div>
        </aside>
        <div className="desk">
          <header className="bar">
            <button className="mobile" onClick={() => showDrawer(true)} aria-label={copy('Menu')}>
              <Menu />
            </button>
            <div className="org">
              <span>
                <Building2 />
              </span>
              <strong>{platform ? data.settings.platform : company.name}</strong>
            </div>
            <div className="bar-tools">
              <Language save={saveLanguage} />
              <button className="bell" aria-label={copy('Updates')} onClick={() => open('updates')}>
                <Bell />
                <i />
              </button>
              {!cloud ? (
                <button
                  className="demo-switch"
                  onClick={() => open('switch')}
                  title={copy('Switch role')}
                >
                  <ArrowLeftRight />
                  {copy('Demo')}
                  <ChevronDown />
                </button>
              ) : (
                <button className="demo-switch" onClick={() => open('account')}>
                  <ShieldCheck />
                  {copy('Development')}
                  <ChevronDown />
                </button>
              )}
            </div>
          </header>
          <main key={pathname} className="sheet">
            {cloud &&
              [
                'products',
                'loans',
                'schedule',
                'disbursements',
                'collections',
                'irrupu',
                'overdue',
                'payments',
                'corrections',
                'ledger',
                'reports',
              ].includes(path) && (
                <p className="testing-note">
                  {copy('Development only. Use fictional loan and payment records.')}
                </p>
              )}
            {allowed ? (
              <Screen />
            ) : (
              <div className="panel">
                <h2 role="alert">{t('denied')}</h2>
                <Button onClick={() => go('dashboard')}>{copy('Dashboard')}</Button>
              </div>
            )}
          </main>
        </div>
        {cloud && popup?.kind === 'account' && (
          <Dialog title="Profile">
            <strong>
              {actor} · {t(role)}
            </strong>
            <p>{copy('Development only. Use fictional loan and payment records.')}</p>
            {cloud.choose && <Button onClick={cloud.choose}>{t('workspace')}</Button>}
            <Button variant="outline" onClick={() => go('settings')}>
              {copy('Settings')}
            </Button>
            <Button variant="ghost" onClick={logout}>
              {t('logout')}
            </Button>
          </Dialog>
        )}
        {cloud && popup?.kind === 'delivery' && (
          <Dialog title="Invitation pending">
            <p role="alert">{copy(invitationMessages[popup.issue ?? 'unknown'])}</p>
            <p>{copy('The invitation is saved. You can resend it from Manage.')}</p>
          </Dialog>
        )}
        {!cloud && popup?.kind === 'switch' && (
          <Dialog title="Switch role">
            <p>{copy('Local demo. Changes stay in this tab.')}</p>
            {accounts.map((a) => (
              <Button
                key={a.role}
                disabled={a.role === role}
                variant={a.role === role ? 'secondary' : 'outline'}
                onClick={() => switchRole(a)}
              >
                <ShieldCheck />
                {t(a.role)}
              </Button>
            ))}
            <Button variant="ghost" onClick={() => open('reset')}>
              {copy('Reset demo')}
            </Button>
            <Button variant="ghost" onClick={logout}>
              <LogOut />
              {t('logout')}
            </Button>
          </Dialog>
        )}
        {!cloud && popup?.kind === 'reset' && (
          <Dialog title="Reset demo" submit="Reset demo" onSave={reset}>
            <p>{copy('Replace all changes in this tab with the original sample records?')}</p>
          </Dialog>
        )}
        {popup?.kind === 'updates' && (
          <Dialog title="Updates">
            {platform ? (
              data.events.slice(0, 6).map((e, i) => (
                <div key={i}>
                  <strong>{copy(e.action)}</strong>
                  <p>{e.detail}</p>
                </div>
              ))
            ) : (
              <>
                <Button variant="outline" onClick={() => go('collections')}>
                  <ListChecks />
                  {copy('Due now')} · {positions.filter((p) => p.loan.issued && p.due > 0).length}
                </Button>
                <Button variant="outline" onClick={() => go('corrections')}>
                  {copy('Corrections')} · {pending}
                </Button>
              </>
            )}
            <p>{dateLabel(day)}</p>
          </Dialog>
        )}
        {popup && (
          <>
            <AdminForms key={'a' + popup.kind} />
            <LoanForms key={'l' + popup.kind} />
            {!platform && <IrrupuForms key={'cash' + popup.kind} />}
            <CollectionForms key={'p' + popup.kind} />
          </>
        )}
        {message && (
          <div className="toast" role="status">
            {copy(message)}
          </div>
        )}
      </div>
    </Workspace.Provider>
  )
}
function Screen() {
  const { path } = useDesk()
  if (path === 'irrupu') return <Irrupu />
  if (path === 'dashboard') return <Dashboard />
  if (['reports', 'ledger', 'audit'].includes(path)) return <Reports />
  if (['loans', 'products', 'disbursements', 'schedule'].includes(path)) return <Lending />
  if (['collections', 'overdue', 'payments', 'corrections'].includes(path)) return <Collections />
  return <Administration />
}

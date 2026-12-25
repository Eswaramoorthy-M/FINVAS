import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Plus, Pencil, UserPlus, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Language } from '@/components/brand'
import { COLLECTOR, HOME, serial, sum } from '../domain/book'
import { useDesk } from './context'
import {
  Title,
  Directory,
  Dialog,
  Table,
  Person,
  Status,
  TextField,
  SelectField,
  Panel,
  Facts,
  Pick,
  copy,
  dateLabel,
  money,
  required,
  value,
} from './ui'

export function Administration() {
  const { data, platform, path, open, owner, positions, person, collector, remote } = useDesk()
  const [filter, set] = useState('All')
  if (path === 'settings') return <Settings />
  if (platform) {
    const owners = path === 'owners'
    return (
      <>
        <Title title={owners ? 'Company owners' : 'Companies'}>
          <Button
            disabled={owners && !data.companies.length}
            onClick={() => open(owners ? 'invite-owner' : 'company')}
          >
            <UserPlus />
            {copy(owners ? 'Invite owner' : 'Add company')}
          </Button>
        </Title>
        <Directory
          items={data.companies.filter(
            (c) => filter === 'All' || (filter === 'Active') === c.active,
          )}
          search={(c) => [c.name, c.email, c.city, c.owner].join(' ')}
          headers={
            owners
              ? ['Owner', 'Company', 'Invitation', '']
              : ['Company', 'Owner', 'Customers', 'Active loans', 'Status', '']
          }
          row={(c) =>
            owners
              ? [
                  <Person
                    name={c.owner || '—'}
                    sub={c.email}
                    onClick={() => open('company-detail', c.id)}
                  />,
                  c.name,
                  <Status value={!c.email ? 'Unassigned' : c.invited ? 'Invited' : 'Accepted'} />,
                  <Button variant="outline" onClick={() => open('invite-owner', c.id)}>
                    {copy('Manage')}
                  </Button>,
                ]
              : [
                  <Person
                    name={c.name}
                    sub={c.city}
                    onClick={() => open('company-detail', c.id)}
                  />,
                  c.owner,
                  c.customers,
                  c.loans,
                  <Status value={c.active ? 'Active' : 'Suspended'} />,
                  <Button variant="outline" onClick={() => open('company-detail', c.id)}>
                    {copy('View')}
                  </Button>,
                ]
          }
        >
          <Pick
            label="Status"
            options={['All', 'Active', 'Suspended']}
            value={filter}
            onChange={set}
          />
        </Directory>
      </>
    )
  }
  if (path === 'staff')
    return (
      <>
        <Title title="Staff & assignments">
          <Button onClick={() => open('staff')}>
            <UserPlus />
            {copy('Invite staff')}
          </Button>
        </Title>
        <Directory
          items={data.staff}
          headers={['Collection Administrator', 'Customers', 'Status', '']}
          search={(s) => s.name + ' ' + s.email}
          row={(s) => [
            <Person name={s.name} sub={s.email} onClick={() => open('staff', s.id)} />,
            data.customers.filter((c) => c.agent === s.id).length,
            <Status value={s.invited ? 'Invited' : s.active ? 'Active' : 'Suspended'} />,
            <div className="actions">
              <Button
                disabled={!!remote && !s.active}
                variant="outline"
                onClick={() => open('assign', s.id)}
              >
                {copy('Assignments')}
              </Button>
              <Button variant="outline" onClick={() => open('staff', s.id)}>
                {copy('Manage')}
              </Button>
            </div>,
          ]}
        />
      </>
    )
  return (
    <>
      <Title title={collector ? 'Assigned customers' : 'Customers'}>
        <Button onClick={() => open('customer')}>
          <Plus />
          {copy('Add customer')}
        </Button>
      </Title>
      <Directory
        items={data.customers.filter((c) => filter === 'All' || c.agent === filter)}
        headers={['Customer', 'Phone', 'Area', ...(owner ? ['Collector'] : []), 'Outstanding', '']}
        search={(c) => [c.id, c.name, c.phone, c.area, c.email].join(' ')}
        row={(c) => [
          <Person name={c.name} sub={c.id} onClick={() => open('customer-detail', c.id)} />,
          c.phone,
          c.area,
          ...(owner ? [person(c.agent)] : []),
          money(
            sum(positions, (p) =>
              p.loan.customer === c.id && p.loan.stage === 'Active' ? p.balance : 0,
            ),
          ),
          <Button variant="outline" onClick={() => open('customer-detail', c.id)}>
            {copy('View')}
          </Button>,
        ]}
      >
        {owner && (
          <Pick
            label="Collector"
            value={filter}
            onChange={set}
            options={['All', ...data.staff.map((s) => [s.id, s.name] as [string, string])]}
          />
        )}
      </Directory>
    </>
  )
}
function Settings() {
  const { t } = useTranslation()
  const {
    saveLanguage,
    data,
    actor,
    platform,
    role,
    open,
    owner,
    company,
    change,
    remote,
    saving,
  } = useDesk()
  const s = data.settings
  return (
    <>
      <Title title="Settings" />
      <div className="settings-grid">
        <Panel title="Profile">
          <Facts
            items={[
              [copy('Name'), actor],
              ['Role', t(role)],
              ['Company', platform ? s.platform : company.name],
              ['Language', <Language save={saveLanguage} />],
            ]}
          />
        </Panel>
        {!owner && !platform ? null : (
          <Panel title={platform ? 'Platform settings' : 'Company settings'}>
            <form
              className="preferences"
              onSubmit={(e) => {
                e.preventDefault()
                const f = new FormData(e.currentTarget)
                change(
                  'Settings updated',
                  actor,
                  (b) => {
                    if (platform) b.settings.platform = required(f, 'platform')
                    else {
                      b.settings.branch = required(f, 'branch')
                      b.settings.phone = required(f, 'phone')
                      b.settings.receipt = required(f, 'receipt')
                    }
                  },
                  platform
                    ? { op: 'settings', platform: value(f, 'platform') }
                    : {
                        op: 'settings',
                        branch: value(f, 'branch'),
                        phone: value(f, 'phone'),
                        receipt: value(f, 'receipt'),
                      },
                )
              }}
            >
              {platform ? (
                <TextField
                  label="Platform name"
                  name="platform"
                  defaultValue={s.platform}
                  pattern=".*\S.*"
                />
              ) : (
                <>
                  <TextField label="Branch" name="branch" defaultValue={s.branch} />
                  <TextField
                    label="Contact number"
                    name="phone"
                    defaultValue={s.phone}
                    pattern="[0-9]{10}"
                  />
                  <TextField label="Receipt message" name="receipt" defaultValue={s.receipt} />
                </>
              )}
              <Button disabled={saving}>{copy('Save changes')}</Button>
            </form>
          </Panel>
        )}
        {remote ? (
          <Panel title="Development">
            <p>{copy('Development only. Use fictional loan and payment records.')}</p>
          </Panel>
        ) : (
          <Panel title="Demo settings">
            <div className="preferences">
              <p>{copy('Local demo. Changes stay in this tab.')}</p>
              <p>INR · Asia/Kolkata</p>
              <Button variant="outline" onClick={() => open('reset')}>
                <RotateCcw />
                {copy('Reset demo')}
              </Button>
            </div>
          </Panel>
        )}
      </div>
    </>
  )
}
export function AdminForms() {
  const {
    platform,
    owner,
    popup,
    data,
    open,
    change,
    positions,
    person,
    remote,
    agent: assignedAgent,
  } = useDesk()
  const kind = popup!.kind,
    id = popup!.id
  if (platform) return <CompanyForms />
  if (owner && ['staff', 'assign', 'staff-status'].includes(kind)) return <StaffForms />
  const c = data.customers.find((r) => r.id === id)
  if (kind === 'customer-detail' && c) {
    const loans = positions.filter((p) => p.loan.customer === c.id)
    const payments = data.payments.filter((p) => loans.some((l) => l.loan.id === p.loan))
    return (
      <Dialog title={c.name} wide>
        <div className="actions">
          <Button variant="outline" onClick={() => open('customer', c.id)}>
            <Pencil />
            {copy('Edit customer')}
          </Button>
          {owner && (
            <Button onClick={() => open('new-loan', c.id)}>
              <Plus />
              {copy('New loan')}
            </Button>
          )}
        </div>
        <Facts
          items={[
            ['Customer ID', c.id],
            ['Phone', c.phone],
            ['Email', c.email],
            ['Area', c.area],
            ['Collector', person(c.agent)],
            ['Outstanding', money(sum(loans, (p) => (p.loan.stage === 'Active' ? p.balance : 0)))],
            [
              'Principal outstanding',
              money(sum(loans, (p) => (p.loan.issued ? p.principalLeft : 0))),
            ],
            [
              'Interest outstanding',
              money(sum(loans, (p) => (p.loan.issued ? p.interestLeft : 0))),
            ],
          ]}
        />
        <h3>{copy('Loans')}</h3>
        <Table
          headers={['Loan ID', 'Product', 'Principal', 'Status', '']}
          rows={loans.map((p) => [
            p.loan.id,
            p.loan.terms.name,
            money(p.loan.principal),
            <Status value={p.status} />,
            <Button variant="outline" onClick={() => open('loan', p.loan.id)}>
              {copy('View')}
            </Button>,
          ])}
        />
        <h3>{copy('Payments & receipts')}</h3>
        <Table
          headers={['Receipt', 'Date', 'Amount', 'Status']}
          rows={payments.map((p) => [
            <button className="link" onClick={() => open('receipt', p.id)}>
              {p.id}
            </button>,
            dateLabel(p.date),
            money(p.amount),
            <Status value={p.status} />,
          ])}
        />
      </Dialog>
    )
  }
  if (kind !== 'customer') return null
  return (
    <Dialog
      title={c ? 'Edit customer' : 'Add customer'}
      submit="Save customer"
      onSave={(f) => {
        const name = required(f, 'name'),
          agent = owner ? value(f, 'agent') : remote ? assignedAgent : COLLECTOR
        const entry = {
          name,
          phone: required(f, 'phone'),
          area: required(f, 'area'),
          email: value(f, 'email'),
          agent,
        }
        change(
          c ? 'Customer updated' : 'Customer added',
          name + ' · ' + person(agent),
          (book) => {
            if (c)
              Object.assign(
                book.customers.find((r) => r.id === c.id)!,
                entry,
              )
            else book.customers.unshift({ ...entry, id: 'KV-' + (1001 + book.customers.length) })
          },
          { op: 'customer', id: c?.id, ...entry },
        )
      }}
    >
      <TextField label="Full name" name="name" defaultValue={c?.name} />
      <TextField
        label="Phone"
        name="phone"
        type="tel"
        pattern="[0-9]{10}"
        maxLength={10}
        placeholder="9876543210"
        defaultValue={c?.phone}
      />
      <TextField label="Area" name="area" defaultValue={c?.area} />
      <TextField
        label="Email (optional)"
        type="email"
        name="email"
        required={false}
        defaultValue={c?.email}
      />
      {owner && (
        <SelectField
          name="agent"
          label="Collector"
          required={false}
          defaultValue={c?.agent}
          options={[
            ...data.staff
              .filter((s) => s.active || s.id === c?.agent)
              .map((s) => [s.id, s.name] as [string, string]),
            ['', copy('Unassigned')],
          ]}
        />
      )}
    </Dialog>
  )
}
function StaffForms() {
  const { data, popup, open, change, remote } = useDesk()
  const s = data.staff.find((r) => r.id === popup!.id)
  if (s && popup!.kind === 'assign') {
    return (
      <Dialog
        title={s.name + ' · ' + copy('Assignments')}
        submit="Save assignments"
        disabled={!s.active}
        onSave={(f) => {
          const ids = f.getAll('customer')
          change(
            'Assignments updated',
            s.name,
            (book) => {
              for (const c of book.customers) {
                if (ids.includes(c.id)) c.agent = s.id
                else if (c.agent === s.id) c.agent = ''
              }
            },
            { op: 'assign', id: s.id, customers: ids.map(String) },
          )
        }}
      >
        <p>{copy('Select customers to assign. Unchecked customers leave this collector.')}</p>
        {data.customers.map((c) => (
          <label key={c.id} className="check">
            <input
              name="customer"
              type="checkbox"
              value={c.id}
              defaultChecked={c.agent === s.id}
              disabled={!s.active}
            />
            {c.name}
            <small>{data.staff.find((x) => x.id === c.agent)?.name ?? '—'}</small>
          </label>
        ))}
      </Dialog>
    )
  }
  if (s && popup!.kind === 'staff-status')
    return (
      <Dialog
        title={s.name}
        submit="Confirm"
        onSave={() =>
          change(
            'Staff access updated',
            s.name,
            (b) => {
              const row = b.staff.find((v) => v.id === s.id)!
              row.invited = false
              row.active = !row.active
            },
            { op: 'staff_status', id: s.id, active: !s.active },
          )
        }
      >
        <p>{copy(s.active ? 'Suspend staff access?' : 'Activate staff access?')}</p>
      </Dialog>
    )
  return (
    <Dialog
      title={s ? 'Manage staff' : 'Invite staff'}
      submit={
        remote
          ? !s || s.invited
            ? 'Send invitation'
            : 'Save changes'
          : s
            ? 'Save changes'
            : 'Simulate invitation'
      }
      onSave={(f) => {
        const name = required(f, 'name'),
          email = required(f, 'email')
        if (data.staff.some((x) => x.id !== s?.id && x.email.toLowerCase() === email.toLowerCase()))
          throw new Error('Email already in use')
        change(
          s ? 'Staff updated' : 'Staff invited',
          name,
          (b) => {
            if (s)
              Object.assign(
                b.staff.find((v) => v.id === s.id)!,
                { name, email },
              )
            else
              b.staff.push({
                id: serial('ST', b.staff.length + 1),
                name,
                email,
                invited: true,
                active: false,
              })
          },
          { op: 'staff', id: s?.id, name, email },
        )
      }}
    >
      <TextField label="Full name" name="name" defaultValue={s?.name} />
      <TextField
        label="Email"
        type="email"
        name="email"
        readOnly={!!remote && !!s && !s.invited}
        defaultValue={s?.email}
      />
      {!remote && <p>{copy('Simulation only. No email is sent.')}</p>}
      {s && (!remote || !s.invited) && (
        <Button type="button" variant="outline" onClick={() => open('staff-status', s.id)}>
          {copy(s.active ? 'Suspend' : s.invited ? 'Simulate acceptance' : 'Activate')}
        </Button>
      )}
    </Dialog>
  )
}
function CompanyForms() {
  const { data, popup, open, change, remote } = useDesk()
  const { kind, id } = popup!
  const [chosen, choose] = useState(id ?? data.companies[0]?.id ?? HOME)
  const c = data.companies.find((r) => r.id === chosen)!
  const update = (action: string, patch: Partial<typeof c>) =>
    change(
      action,
      c.name,
      (b) =>
        Object.assign(
          b.companies.find((x) => x.id === chosen)!,
          patch,
        ),
      patch.active !== undefined
        ? { op: 'company_status', id: chosen, active: patch.active }
        : patch.name
          ? { op: 'company', id: chosen, name: patch.name, city: patch.city! }
          : { op: 'owner', id: chosen, owner: patch.owner!, email: patch.email! },
    )
  if (kind === 'company-detail')
    return (
      <Dialog title={c.name}>
        <Facts
          items={[
            ['City', c.city],
            ['Status', <Status value={c.active ? 'Active' : 'Suspended'} />],
            ['Owner', c.owner],
            ['Email', c.email],
            ['Customers', c.customers],
            ['Active loans', c.loans],
            ['Outstanding', money(c.outstanding)],
            ['Last 30 days', money(c.collected)],
          ]}
        />
        <div className="actions">
          <Button onClick={() => open('company', c.id)}>{copy('Edit company')}</Button>
          <Button variant="outline" onClick={() => open('invite-owner', c.id)}>
            {copy('Manage owner')}
          </Button>
          <Button variant="outline" onClick={() => open('company-status', c.id)}>
            {copy(c.active ? 'Suspend' : 'Activate')}
          </Button>
        </div>
      </Dialog>
    )
  if (kind === 'company-status')
    return (
      <Dialog
        title={c.name}
        submit="Confirm"
        onSave={() =>
          update(c.active ? 'Company suspended' : 'Company activated', { active: !c.active })
        }
      >
        <p>
          {copy(c.active ? 'Suspend company access for all staff?' : 'Activate company access?')}
        </p>
      </Dialog>
    )
  if (kind === 'invite-owner')
    return (
      <Dialog
        title="Invite owner"
        submit={remote ? 'Send invitation' : 'Simulate invitation'}
        onSave={(f) =>
          update('Owner invited', {
            owner: required(f, 'owner'),
            email: required(f, 'email'),
            invited: true,
          })
        }
      >
        <SelectField
          label="Company"
          value={chosen}
          options={data.companies.map((x) => [x.id, x.name])}
          onChange={(e) => choose(e.target.value)}
        />
        <div className="form-stack" key={chosen}>
          <TextField label="Owner" name="owner" defaultValue={c.owner} />
          <TextField label="Email" type="email" name="email" defaultValue={c.email} />
        </div>
        <p>
          {copy(
            remote
              ? 'Upon acceptance, this owner replaces the current owner.'
              : 'Simulation only. No email is sent.',
          )}
        </p>
        {c.invited && !remote && (
          <Button
            type="button"
            variant="outline"
            onClick={() => update('Owner activated', { invited: false })}
          >
            {copy('Simulate acceptance')}
          </Button>
        )}
      </Dialog>
    )
  if (kind !== 'company') return null
  return (
    <Dialog
      title={id ? 'Edit company' : 'Add company'}
      submit={id ? 'Save changes' : 'Create company'}
      onSave={(f) => {
        const name = required(f, 'name'),
          city = required(f, 'city')
        if (id) update('Company updated', { name, city })
        else {
          const owner = remote ? value(f, 'owner') : required(f, 'owner'),
            email = remote ? value(f, 'email') : required(f, 'email')
          if (!!owner !== !!email) throw new Error('Complete the required fields')
          change(
            'Company created',
            name,
            (b) =>
              b.companies.push({
                name,
                city,
                owner,
                email,
                id: serial('CO', b.companies.length + 1),
                active: true,
                invited: true,
                customers: 0,
                loans: 0,
                outstanding: 0,
                collected: 0,
              }),
            { op: 'company', name, city, owner, email },
          )
        }
      }}
    >
      <TextField label="Company name" name="name" defaultValue={id ? c.name : ''} />
      <TextField label="City" name="city" defaultValue={id ? c.city : ''} />
      {!id && (
        <>
          <TextField required={!remote} label="Owner" name="owner" />
          <TextField required={!remote} label="Email" name="email" type="email" />
          <p>
            {copy(
              remote
                ? 'Optional. Enter both owner and email to send an invitation.'
                : 'Simulation only. No email is sent.',
            )}
          </p>
        </>
      )}
    </Dialog>
  )
}

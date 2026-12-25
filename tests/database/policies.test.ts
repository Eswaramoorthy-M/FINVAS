import { defaults, plan as calculatePlan } from '@/features/workspace/domain/vatti'
import type { Policy } from '@/features/workspace/domain/vatti'
import type { Frequency } from '@/features/workspace/domain/book'
import { PGlite } from '@electric-sql/pglite'
import { readdirSync, readFileSync } from 'node:fs'
import { beforeAll, afterAll, test, expect } from 'vitest'

const db = new PGlite()
const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const run = (sql: string) => db.exec(sql)
const staff = (n: number) =>
  run(
    "set role authenticated; select set_config('request.jwt.claim.sub','" +
      id(n + 100) +
      "',false)",
  )
const admin = (sql: string) => run('reset role;' + sql)
const customers = async () =>
  (
    await db.query<{ customer_code: string }>(
      'select customer_code from customers order by customer_code',
    )
  ).rows.map((row) => row.customer_code)

beforeAll(async () => {
  await run(`create role anon;create role authenticated;
 create schema auth; create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz default now(),deleted_at timestamptz,is_anonymous boolean default false);
 create function auth.uid() returns uuid language sql stable as
 $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 insert into auth.users(id,email) values ${[1, 2, 3, 4, 5, 6].map((n) => "('" + id(n + 100) + "','" + (n === 5 ? 'nonstaff' : n) + "@example.test')").join(',')};`)
  for (const file of readdirSync('supabase/migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    await run(readFileSync('supabase/migrations/' + file, 'utf8'))
  }
  await run(readFileSync('tests/database/fictional.sql', 'utf8'))
})
afterAll(() => db.close())
test('anonymous requests have no customer access', async () => {
  await run('set role anon')
  await expect(customers()).rejects.toThrow(/permission denied/)
})
test('platform sees tenant directory without implicit customer access', async () => {
  await staff(1)
  expect((await db.query('select name from tenants')).rows).toHaveLength(2)
  expect(await customers()).toEqual([])
})
test.each([
  [2, ['A1', 'A2']],
  [3, ['A1']],
  [4, ['B1']],
  [5, []],
  [6, ['A1', 'A2', 'B1']],
] as const)('scope for profile %i', async (n, codes) => {
  await staff(n)
  expect(await customers()).toEqual(codes)
})
test('company creation is restricted to the platform owner, name-only and audited', async () => {
  for (const subject of [2, 3, 5]) {
    await staff(subject)
    await expect(run("insert into tenants(name) values ('Other')")).rejects.toThrow(
      /row-level security/,
    )
  }
  await staff(1)
  await expect(run("insert into tenants(name,is_active) values ('Other',false)")).rejects.toThrow(
    /permission denied/,
  )
  await expect(run("insert into tenants(name) values ('   ')")).rejects.toThrow()
  const inserted = await db.query<{ id: string }>(
    "insert into tenants(name) values ('New Company') returning id",
  )
  const company = inserted.rows[0]!.id
  await admin('select 1')
  const logs = await db.query(
    "select actor_id from audit_logs where action='tenants.insert' and tenant_id=$1",
    [company],
  )
  expect(logs.rows).toEqual([{ actor_id: id(1) }])
  await staff(2)
  expect((await db.query('select id from tenants where id=$1', [company])).rows).toEqual([])
})
test('tenant staff can only write their own language and it is audited', async () => {
  await staff(2)
  expect((await db.query("update profiles set language='ta' returning id")).rows).toEqual([
    { id: id(2) },
  ])
  for (const sql of [
    'update profiles set is_active=true',
    'select * from auth_identities',
    'delete from audit_logs',
    "update tenant_memberships set role='tenant_owner'",
    'insert into customers default values',
    'select email from customers',
  ]) {
    await expect(run(sql)).rejects.toThrow(/permission denied/)
  }
  await admin('select 1')
  expect(
    (await db.query("select actor_id from audit_logs where action='profiles.update'")).rows,
  ).toEqual([{ actor_id: id(2) }])
})
test('tenant mismatch and non-collector assignments are rejected by Postgres', async () => {
  await admin('select 1')
  for (const [c, m] of [
    [33, 22],
    [32, 21],
  ] as const)
    await expect(
      run(
        "insert into customer_assignments(tenant_id,customer_id,membership_id) values ('" +
          id(11) +
          "','" +
          id(c) +
          "','" +
          id(m) +
          "')",
      ),
    ).rejects.toThrow(/foreign key/)
})
import { randomUUID } from 'node:crypto'
import type { Book } from '@/features/workspace/domain/book'
const cmd = async (
  op: string,
  body: Record<string, unknown>,
  tenant: string | null = id(11),
  request: string = randomUUID(),
) =>
  (
    await db.query<{
      result: {
        id: string
        invitation: string
        interest: number
        rows: { date: string; amount: number }[]
      }
    }>('select public.workspace_command($1,$2,$3,$4) as result', [
      tenant,
      op,
      JSON.stringify({ rules: 'development-flat-v1', ...body }),
      request,
    ])
  ).rows[0]!.result
const snapshot = async (tenant: string | null = id(11)) =>
  (await db.query<{ data: Book }>('select public.workspace_read($1) as data', [tenant])).rows[0]!
    .data
test('anonymous, unrelated staff and platform cannot read tenant loan records', async () => {
  await run('set role anon')
  await expect(snapshot()).rejects.toThrow()
  for (const n of [1, 4, 5]) {
    await staff(n)
    await expect(snapshot()).rejects.toThrow()
    await expect(cmd('customer', { name: 'Denied' })).rejects.toThrow()
  }
  await staff(1)
  expect((await snapshot(null)).customers).toEqual([])
  await staff(3)
  expect((await snapshot()).customers.map((c) => c.id)).toEqual(['A1'])
  await expect(
    cmd('customer', { id: 'A2', phone: '0000000001', name: 'Wrong', area: 'Town' }),
  ).rejects.toThrow()
  await expect(cmd('staff', { name: 'Name', email: 'someone@example.test' })).rejects.toThrow()
})
test('verified invitations are role specific and cannot be claimed twice', async () => {
  await admin(
    "insert into auth.users(id,email,email_confirmed_at) values ('" +
      id(107) +
      "','new@example.test',null),('" +
      id(108) +
      "','collector@example.test',now())",
  )
  await staff(1)
  const company = await cmd(
    'company',
    { name: 'Test company', city: 'Town', owner: 'New Owner', email: 'new@example.test' },
    null,
  )
  const address = async () =>
    (await db.query('select public.invitation_address($1) as address', [company.invitation])).rows
  await staff(2)
  await expect(address()).rejects.toThrow()
  await staff(1)
  expect(await address()).toEqual([{ address: 'new@example.test' }])
  const claim = async () => (await db.query('select public.claim_invitations() as n')).rows[0]
  await staff(7)
  expect(await claim()).toEqual({ n: 0 })
  await admin("update auth.users set email_confirmed_at=now() where id='" + id(107) + "'")
  await staff(7)
  expect(await claim()).toEqual({ n: 1 })
  expect(await claim()).toEqual({ n: 0 })
  const invitation = await cmd(
    'staff',
    { name: 'New Collector', email: 'collector@example.test' },
    company.id,
  )
  await staff(8)
  expect(await claim()).toEqual({ n: 1 })
  const customer = await cmd(
    'customer',
    { name: 'New', phone: '0000000001', area: 'Town', agent: id(22) },
    company.id,
  )
  expect((await snapshot(company.id)).customers[0]?.agent).toBe(invitation.invitation)
  await staff(7)
  await cmd('assign', { id: invitation.invitation, customers: [] }, company.id)
  await staff(8)
  expect((await snapshot(company.id)).customers).toHaveLength(0)
  await expect(
    cmd('customer', { id: customer.id, phone: '0000000001', area: 'Town', name: 'No' }, company.id),
  ).rejects.toThrow()
  await staff(7)
  await cmd('staff_status', { id: invitation.invitation, active: false }, company.id)
  await staff(8)
  await expect(snapshot(company.id)).rejects.toThrow()
  await staff(1)
  await cmd('company_status', { id: company.id, active: false }, null)
  await staff(7)
  await expect(snapshot(company.id)).rejects.toThrow()
})
test('versioned schedules, collections, retries, closure and reversal reconcile to paise', async () => {
  await staff(2)
  const product = { name: 'Plan', count: 3, rate: 500, frequency: 'Monthly', active: true }
  await expect(cmd('product', product)).rejects.toThrow('Development lending disabled')
  await admin('update finvas_private.configuration set development_lending=true')
  await staff(2)
  const plan = await cmd('product', product)
  const body = {
    customer: 'A1',
    product: plan.id,
    version: 1,
    principal: 10010,
    first: '2040-01-31',
  }
  const preview = await cmd('preview', body)
  expect(preview.interest).toBe(501)
  expect(preview.rows[1]?.date).toBe('2040-02-29')
  expect(preview.rows.reduce((s, v) => s + v.amount, 0)).toBe(10511)
  const loan = await cmd('draft', body)
  await cmd('product', { ...product, id: plan.id, version: 2, rate: 800 })
  const issue = { id: loan.id, method: 'Cash', reference: 'Test' }
  await expect(cmd('issue', issue)).rejects.toThrow()
  await cmd('approve', loan)
  await expect(cmd('issue', issue)).rejects.toThrow('Insufficient company cash')
  const opening = {
    amount: 100000000,
    kind: 'Opening',
    reference: 'Initial balance',
    date: ((await snapshot()) as Book & { day: string }).day,
  }
  await cmd('cash_entry', opening)
  await expect(cmd('cash_entry', opening)).rejects.toThrow('Opening cash already recorded')
  await cmd('issue', issue)
  await expect(cmd('issue', issue)).rejects.toThrow()
  const date = (
    await db.query<{ day: string }>(
      "select ((now() at time zone 'Asia/Kolkata')::date)::text as day",
    )
  ).rows[0]!.day
  await staff(3)
  const data = await snapshot()
  expect(data.loans[0]?.terms.rate).toBe(500)
  expect(data.products).toEqual([])
  const input = { id: loan.id, method: 'Cash', amount: 4500, expected: 10511, date }
  const key = randomUUID()
  const pay = await cmd('collect', input, id(11), key)
  expect(await cmd('collect', input, id(11), key)).toEqual(pay)
  await expect(cmd('collect', { ...input, amount: 30 }, id(11), key)).rejects.toThrow()
  await expect(cmd('collect', input)).rejects.toThrow()
  await expect(cmd('collect', { ...input, expected: 6011, amount: 6012 })).rejects.toThrow()
  const final = await cmd('collect', { ...input, expected: 6011, amount: 6011 })
  expect((await snapshot()).payments[0]?.balance).toBe(0)
  await cmd('request', { id: pay.id, reason: 'Correction' })
  await expect(cmd('reverse', pay)).rejects.toThrow()
  await staff(2)
  await cmd('reverse', pay)
  await expect(cmd('reverse', pay)).rejects.toThrow()
  await cmd('request', { id: final.id, reason: 'Review' })
  await cmd('decline', final)
  expect((await snapshot()).payments.map((p) => p.status)).toEqual(['Declined', 'Reversed'])
  await staff(1)
  expect((await snapshot(null)).companies.find((c) => c.id === id(11))?.outstanding).toBe(4500)
  await admin('select 1')
  expect(
    (
      await db.query(
        'select sum(principal+interest)::int as net from finvas_private.collection_allocations',
      )
    ).rows,
  ).toEqual([{ net: 6011 }])
  expect(
    (await db.query('select count(*)::int as n from finvas_private.ledger_entries')).rows,
  ).toEqual([{ n: 4 }])
})
const vatti = async (op: string, body: Record<string, unknown>) =>
  cmd(op, {
    ...body,
    rules:
      body.policy || body.revision !== undefined ? 'development-vatti-v2' : 'development-flat-v1',
  })
async function productFor(policy: Policy, frequency: Frequency = 'Monthly', count = 3) {
  const item = {
    name: 'Rules ' + frequency,
    frequency,
    count,
    active: true,
    rate: 200,
    policy,
    interval: frequency === 'Weekly' ? 7 : 1,
    version: 1,
  }
  const product = await vatti('product', item)
  return { ...item, id: product.id }
}
async function loanFor(policy: Policy, principal = 1000000, previous?: string, payoff = 0) {
  const p = await productFor(policy)
  const first = ((await snapshot()) as Book & { day: string }).day
  const loan = await cmd('draft', {
    customer: 'A1',
    product: p.id,
    version: 1,
    principal,
    first,
    previous,
    payoff,
  })
  await cmd('approve', loan)
  await cmd('issue', { ...loan, method: 'Cash', reference: 'sample' })
  return { id: loan.id, date: first }
}
const flexible: Policy = {
  ...defaults,
  repayment: 'flexible',
  basis: 'reducing',
  ratePeriod: 'cycle',
  allocation: 'interest',
  settlement: 'due_only',
  renewal: 'offset',
  advance: false,
}
test('product settings stay tenant scoped and reject contradictory terms', async () => {
  await admin('update finvas_private.configuration set development_lending=true')
  await staff(3)
  await expect(productFor(defaults)).rejects.toThrow('Access denied')
  await staff(2)
  for (const bad of [
    { ...defaults, excluded: [1, 2, 3, 4, 5, 6, 7] },
    { ...flexible, upfront: true },
    { ...defaults, minimum: 100, maximum: 1 },
    { ...defaults, settlement: 'disabled' as const, renewal: 'offset' as const },
  ])
    await expect(productFor(bad)).rejects.toThrow('Check product rules')
  const p = await productFor({ ...defaults, maximum: 500000 })
  await expect(
    cmd('preview', { product: p.id, version: 1, principal: 500001, first: '2040-01-31' }),
  ).rejects.toThrow()
  await staff(4)
  await expect(
    cmd('preview', { product: p.id, version: 1, principal: 400000, first: '2040-01-31' }, id(12)),
  ).rejects.toThrow()
})
test('calendar and rounding agree with TypeScript across daily, weekly, monthly and custom products', async () => {
  await staff(2)
  for (const frequency of ['Daily', 'Weekly', 'Monthly', 'Custom'] as const) {
    const policy: Policy = {
      ...defaults,
      rounding: frequency === 'Weekly' ? 'rupee' : 'paise',
      weekday: frequency === 'Weekly' ? 1 : 0,
      monthDay: frequency === 'Monthly' ? 15 : 0,
      excluded: [7],
      holidays: ['2040-02-01', '2040-02-15'],
    }
    const p = await productFor(policy, frequency, 6)
    const first = '2040-01-31',
      principal = 102519
    const preview = await cmd('preview', { product: p.id, version: 1, principal, first })
    const plan = calculatePlan(p, principal, first)
    expect(preview.rows).toMatchObject(plan.rows)
    expect(preview.rows.map((r) => r.date)).not.toContain('2040-02-15')
    expect(preview.rows.reduce((s, r) => s + r.amount, 0)).toBe(principal + plan.interest)
  }
})
test('split, partial principal, interest only, settlement and owner reversal preserve exact balances', async () => {
  await staff(2)
  const l = await loanFor(flexible)
  await staff(3)
  const pay = {
    ...l,
    amount: 20000,
    mode: 'interest',
    method: 'Cash',
    expected: 1060000,
    revision: 0,
  }
  const receipt = await vatti('collect', pay)
  await expect(vatti('collect', pay)).rejects.toThrow()
  const second = await vatti('collect', {
    ...pay,
    amount: 500000,
    mode: 'principal',
    revision: 1,
    expected: 1040000,
  })
  let data = await snapshot()
  expect(data.payments.find((p) => p.id === receipt.id)).toMatchObject({
    principalPaid: 0,
    interestPaid: 20000,
  })
  expect(data.payments.find((p) => p.id === second.id)).toMatchObject({
    balance: 520000,
    principalPaid: 500000,
  })
  expect(data.loans.find((x) => x.id === l.id)?.installments?.map((r) => r.fee)).toEqual([
    20000, 10000, 10000,
  ])
  const settle = { ...pay, amount: 500000, mode: 'settle', expected: 520000, revision: 2 }
  await expect(vatti('collect', settle)).rejects.toThrow()
  await staff(2)
  const last = await vatti('collect', settle)
  expect((await snapshot()).payments.find((p) => p.id === last.id)?.balance).toBe(0)
  await cmd('request', { ...last, reason: 'Correction' })
  await cmd('reverse', last)
  data = await snapshot()
  expect(data.loans.find((x) => x.id === l.id)).toMatchObject({ received: 520000 })
  expect(data.loans.find((x) => x.id === l.id)?.installments?.map((r) => r.fee)).toEqual([
    20000, 10000, 10000,
  ])
})
test('upfront interest and renewal offset reduce cash once and keep noncash receipts out of collections', async () => {
  await staff(2)
  const old = await loanFor(flexible)
  await expect(snapshot(null)).rejects.toThrow()
  const next = await loanFor({ ...defaults, upfront: true }, 2000000, old.id, 1020000)
  const data = await snapshot()
  expect(data.loans.find((l) => l.id === next.id)).toMatchObject({
    previous: old.id,
    upfront: 40000,
    payoff: 1020000,
  })
  expect(data.payments.find((p) => p.loan === old.id)).toMatchObject({
    amount: 1020000,
    balance: 0,
    method: 'Renewal',
  })
  await staff(1)
  const summary = (await snapshot(null)).companies.find((c) => c.id === id(11))
  await admin('select 1')
  expect(
    (
      await db.query(
        'select d.principal from finvas_private.disbursements d join finvas_private.loans l on l.id=d.loan_id where l.code=$1',
        [next.id],
      )
    ).rows[0],
  ).toEqual({ principal: 940000 })
  const net = await db.query<{ n: number }>(
    "select sum(c.amount)::int as n from finvas_private.collections c left join finvas_private.corrections k on k.collection_id=c.id where c.method<>'Renewal' and coalesce(k.status,'')<>'Reversed'",
  )
  expect(summary?.collected).toBe(net.rows[0]!.n)
})
test('missed visits defer a cycle only when authorized and never count as collections', async () => {
  await staff(2)
  const l = await loanFor({ ...defaults, missed: 'extend', partial: false, advance: false })
  await staff(3)
  const pay = { ...l, revision: 0, mode: 'auto', method: 'Cash', amount: 100, expected: 1020000 }
  await expect(vatti('collect', pay)).rejects.toThrow()
  const input = { ...l, revision: 0, reason: 'Shop closed', extend: true }
  await vatti('visit', input)
  await expect(vatti('visit', { ...input, revision: 1 })).rejects.toThrow()
  const updated = (await snapshot()).loans.find((v) => v.id === l.id)!
  expect(updated.received).toBe(0)
  expect(updated.visits?.[0]?.reason).toBe('Shop closed')
  expect(updated.installments![0]!.date > l.date).toBe(true)
  await expect(vatti('collect', { ...pay, revision: 1, amount: 340000 })).rejects.toThrow()
})
test('locked allocation allows partial payments without overriding priority and survives product edits', async () => {
  await staff(2)
  const policy: Policy = { ...defaults, allocation: 'interest', manualSplit: false }
  const loan = await loanFor(policy)
  const before = (await snapshot()).loans.find((x) => x.id === loan.id)!
  await vatti('product', {
    ...before.terms,
    version: 2,
    policy: { ...policy, manualSplit: true, allocation: 'principal' },
  })
  await staff(3)
  const body = { ...loan, revision: 0, amount: 3000, expected: 1020000, method: 'Cash' }
  await expect(vatti('collect', { ...body, mode: 'principal' })).rejects.toThrow(
    'Payment does not match product rules',
  )
  const posted = await vatti('collect', { ...body, mode: 'auto' })
  const data = await snapshot()
  expect(data.loans.find((x) => x.id === loan.id)?.terms).toMatchObject({ version: 1, policy })
  expect(data.payments.find((p) => p.id === posted.id)).toMatchObject({
    principalPaid: 0,
    interestPaid: 3000,
  })
})
test('Irrupu reserves submitted cash, protects other tenants and releases only on confirmation', async () => {
  await staff(2)
  const owner = (await snapshot()) as Book & { day: string }
  const date = owner.day
  await staff(3)
  const initial = (await snapshot()).availableCash!
  expect(initial).toBeGreaterThan(400)
  const expense = {
    date,
    amount: 100,
    category: 'Fuel',
    reference: '',
    note: 'Petrol',
    method: 'Cash',
    agent: id(21),
  }
  await expect(cmd('expense', { ...expense, method: 'UPI' })).rejects.toThrow()
  await expect(cmd('expense', { ...expense, amount: 0 })).rejects.toThrow()
  await expect(cmd('expense', { ...expense, amount: initial + 1 })).rejects.toThrow(
    'Insufficient cash in hand',
  )
  await expect(cmd('cash_entry', { ...expense, kind: 'Deposit', reference: 'X' })).rejects.toThrow(
    'Access denied',
  )
  const key = randomUUID()
  const ex = await cmd('expense', expense, id(11), key)
  expect(await cmd('expense', expense, id(11), key)).toEqual(ex)
  await cmd('expense', { ...expense, reference: 'UTR12', method: 'UPI' })
  const current = await snapshot()
  expect(current.availableCash).toBe(initial - 100)
  expect(current.expenses.find((x) => x.id === ex.id)?.agent).toBe(id(22))
  const input = { kind: 'Handover', amount: initial - 100, reference: 'Bag A', date }
  const cash = await cmd('cash_entry', input)
  expect((await snapshot()).availableCash).toBe(0)
  await expect(cmd('cash_entry', input)).rejects.toThrow('Insufficient cash in hand')
  await expect(cmd('accept_cash', { ...cash, date })).rejects.toThrow('Access denied')
  await expect(cmd('reverse_expense', { ...ex, date, reason: 'Error' })).rejects.toThrow()
  await staff(4)
  expect((await snapshot(id(12))).expenses).toEqual([])
  await expect(cmd('accept_cash', { ...cash, date }, id(12))).rejects.toThrow()
  await staff(1)
  expect((await snapshot(null)).movements).toEqual([])
  await staff(2)
  expect((await snapshot()).availableCash).toBe(owner.availableCash)
  await cmd('accept_cash', { ...cash, date })
  await expect(cmd('accept_cash', { ...cash, date })).rejects.toThrow()
  expect((await snapshot()).availableCash).toBe(owner.availableCash! + initial - 100)
  await cmd('reverse_expense', { ...ex, date, reason: 'Wrong amount' })
  await staff(3)
  const pending = await cmd('cash_entry', { ...input, amount: 100 })
  await staff(2)
  await cmd('decline_cash', { ...pending, date, reason: 'Not received' })
  const deposit = await cmd('cash_entry', { ...input, amount: 200, kind: 'Deposit' })
  const funded = (await snapshot()).availableCash!
  await cmd('reverse_cash', { ...deposit, date, reason: 'Duplicate' })
  expect((await snapshot()).availableCash).toBe(funded - 200)
  await staff(3)
  expect((await snapshot()).availableCash).toBe(100)
  expect((await snapshot()).movements.map((x) => x.kind)).not.toContain('Deposit')
  await expect(run('select * from finvas_private.field_expenses')).rejects.toThrow()
})
test('re-lending consumes confirmed physical cash, never a pending handover or digital receipt', async () => {
  await staff(2)
  const date = ((await snapshot()) as Book & { day: string }).day
  const product = await productFor({ ...defaults, upfront: true }, 'Daily', 5)
  const draft = async (principal: number) => {
    const loan = await cmd('draft', {
      customer: 'A1',
      product: product.id,
      version: 1,
      principal,
      first: date,
    })
    await cmd('approve', loan)
    return { ...loan, method: 'Cash', reference: 'Rotation' }
  }
  const starting = (await snapshot()).availableCash!
  // Spend the existing till, retaining at most a paise due to rounding.
  const first = await draft(Math.floor((starting * 100) / 98))
  await cmd('issue', first)
  const residue = (await snapshot()).availableCash!
  expect(residue).toBeLessThanOrEqual(1)
  const next = await draft(100)
  const digital = await draft(100)
  await cmd('issue', { ...digital, method: 'UPI' })
  expect((await snapshot()).availableCash).toBe(residue)
  await staff(3)
  const handover = await cmd('cash_entry', {
    date,
    kind: 'Handover',
    amount: 100,
    reference: 'Second round',
  })
  await staff(2)
  await expect(cmd('issue', next)).rejects.toThrow('Insufficient company cash')
  expect((await snapshot()).loans.find((l) => l.id === next.id)?.stage).toBe('Approved')
  await cmd('accept_cash', { ...handover, date })
  await cmd('issue', next)
  expect((await snapshot()).availableCash).toBe(residue + 2)
})
test('loss of assignment, membership, tenant and profile access takes effect for the same subject', async () => {
  await admin('delete from customer_assignments')
  await staff(3)
  expect(await customers()).toEqual([])
  await admin("update tenant_memberships set is_active=false where profile_id='" + id(2) + "'")
  await staff(2)
  expect(await customers()).toEqual([])
  await admin("update tenants set is_active=false where id='" + id(12) + "'")
  await staff(4)
  expect(await customers()).toEqual([])
  await staff(6)
  expect(await customers()).toEqual(['A1', 'A2'])
  await admin("update profiles set is_active=false where id='" + id(6) + "'")
  await staff(6)
  expect(await customers()).toEqual([])
})

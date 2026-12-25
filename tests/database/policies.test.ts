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

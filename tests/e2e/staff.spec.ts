import { test, expect } from '@playwright/test'
import type { Page } from '@playwright/test'
import english from '../../src/i18n/en.json' with { type: 'json' }
import tamil from '../../src/i18n/ta.json' with { type: 'json' }
import hindi from '../../src/i18n/hi.json' with { type: 'json' }
import kannada from '../../src/i18n/kn.json' with { type: 'json' }
import telugu from '../../src/i18n/te.json' with { type: 'json' }
import malayalam from '../../src/i18n/ml.json' with { type: 'json' }

const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const companies = [
  { id: id(11), name: 'Kaveri Finance', is_active: true },
  { id: id(12), name: 'Nilgiri Finance', is_active: true },
]
import { PGlite } from '@electric-sql/pglite'
import { readdirSync, readFileSync } from 'node:fs'

let db: PGlite
test.beforeAll(async () => {
  db = new PGlite()
  await db.exec(`create role anon;create role authenticated;
 create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz default now(),deleted_at timestamptz,is_anonymous boolean default false);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 insert into auth.users(id,email) values ${[1, 2, 3, 4, 5, 6].map((n) => "('" + id(n + 100) + "','" + n + "@example.test')").join(',')};`)
  for (const name of readdirSync('supabase/migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort())
    await db.exec(readFileSync('supabase/migrations/' + name, 'utf8'))
  await db.exec(readFileSync('tests/database/fictional.sql', 'utf8'))
  await db.exec(
    "update finvas_private.configuration set development_lending=true;update public.customers set phone='0000000001',area='Town';",
  )
  await db.exec(`set role authenticated;select set_config('request.jwt.claim.sub','${id(102)}',false);
  select public.workspace_command('${id(11)}','cash_entry',jsonb_build_object('kind','Deposit','amount',50000000,'reference','Test float','date',(now() at time zone 'Asia/Kolkata')::date),gen_random_uuid()); reset role;`)
})
test.afterAll(async () => {
  await db.close()
})
// The SDK contacts only this test transport. Each workspace RPC runs against
// the actual migrations with the authenticated role and a synthetic subject.
async function intercept(page: Page) {
  let staff = 'owner'

  const user = () => ({
    id: id(1),
    email: staff + '@example.test',
    aud: 'authenticated',
    role: 'authenticated',
    app_metadata: {},
    user_metadata: {},
  })
  await page.route('https://localfixture.supabase.co/**', async (route) => {
    const req = route.request(),
      url = new URL(req.url())
    const endpoint = url.pathname.split('/').pop()
    const body = req.postData() ? req.postDataJSON() : {}
    const respond = (json: unknown, status = 200) =>
      route.fulfill({
        status,
        json,
        headers: {
          'content-range': Array.isArray(json)
            ? '0-' + Math.max(0, json.length - 1) + '/' + json.length
            : '*/*',
        },
      })
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204 })
    if (endpoint === 'token' || endpoint === 'verify') {
      if (body.email) staff = body.email.split('@')[0]
      if (staff === 'bad' || body.token_hash === 'expired')
        return respond({ message: 'invalid', code: 'invalid_credentials' }, 400)
      return respond({
        user: user(),
        access_token: 'test-session-only',
        refresh_token: 'test-refresh-only',
        expires_in: 3600,
        token_type: 'bearer',
      })
    }
    if (endpoint === 'logout' || endpoint === 'recover') return respond({})
    if (endpoint === 'user') return respond(user())
    if (endpoint === 'profiles') {
      if (req.method() === 'PATCH') return respond({ id: id(2) })
      return respond([{ id: id(2), display_name: 'Priya N', language: null }])
    }
    if (endpoint === 'platform_roles')
      return respond(staff === 'platform' ? [{ role: 'platform_owner' }] : [])
    if (endpoint === 'tenant_memberships') {
      const rows = ['platform', 'suspended'].includes(staff)
        ? []
        : companies.slice(0, staff === 'multi' ? 2 : 1)
      return respond(
        rows.map((tenants) => ({
          tenants,
          role: staff === 'collector' ? 'collection_admin' : 'tenant_owner',
        })),
      )
    }
    if (
      endpoint === 'claim_invitations' ||
      endpoint === 'workspace_read' ||
      endpoint === 'workspace_command'
    ) {
      const subject =
        staff === 'platform' ? 101 : staff === 'collector' ? 103 : staff === 'multi' ? 106 : 102
      try {
        const value = await db.transaction(async (tx) => {
          await tx.exec(
            'set local role authenticated; set local "request.jwt.claim.sub"=\'' +
              id(subject) +
              "';",
          )
          const sql =
            endpoint === 'workspace_read'
              ? 'select workspace_read($1) as value'
              : endpoint === 'workspace_command'
                ? 'select workspace_command($1,$2,$3,$4) as value'
                : 'select claim_invitations() as value'
          const args =
            endpoint === 'workspace_read'
              ? [body.t]
              : endpoint === 'workspace_command'
                ? [body.t, body.op, JSON.stringify(body.b), body.request]
                : []
          return (await tx.query<{ value: unknown }>(sql, args)).rows[0]?.value
        })
        return respond(value)
      } catch (err) {
        console.error(err)
        return respond({ message: 'rejected' }, 403)
      }
    }
    return route.abort()
  })
}
test.beforeEach(async ({ page }) => {
  await intercept(page)
})
async function login(page: Page, staff: string) {
  await page.goto('/login')
  await page.getByLabel('Email address').fill(staff + '@example.test')
  await page.getByLabel('Password', { exact: true }).fill('test-pass')
  await page.getByRole('button', { name: 'Sign in' }).click()
}
for (const [staff, path, record] of [
  ['owner', 'customers', 'Bala D'],
  ['collector', 'assigned', 'Anu K'],
  ['platform', 'tenants', 'Kaveri Finance'],
] as const) {
  test(staff + ' lands in assigned directory and signs out', async ({ page }) => {
    if (staff === 'collector') await page.setViewportSize({ width: 360, height: 760 })
    await login(page, staff)
    await expect(page).toHaveURL('/admin/dashboard')
    await expect(page.locator('.demo-switch')).toHaveText('Development')
    await page.goto('/admin/' + path)
    await expect(page.getByText(record)).toBeVisible()
    await page.evaluate(() => document.fonts.ready)
    await page.screenshot({ path: 'test-results/' + staff + '.png', fullPage: true })
    if (staff === 'collector') await expect(page.getByText('Bala D')).toHaveCount(0)
    await page.reload()
    await expect(page.getByText(record)).toBeVisible()
    await expect(page.getByText('Chitra S')).toHaveCount(0)
    await page.getByLabel('Language').selectOption('ta')
    if (staff === 'collector') await page.locator('.bar .mobile').click()
    await expect(page.locator('.account-row button')).toHaveAttribute('aria-label', tamil.logout)
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true)
    await page.locator('.account-row button').click()
    await expect(page).toHaveURL('/login')
    await page.goto('/admin/' + path)
    await expect(page).toHaveURL('/login')
    await expect(page.getByText(record)).toHaveCount(0)
  })
}
test('only a platform administrator can submit a new company', async ({ page }) => {
  await login(page, 'platform')
  await page.getByRole('button', { name: english.addCompany }).click()
  await page.getByLabel(english.companyName).fill('  Example Company  ')
  await page.getByLabel('City').fill('Chennai')
  const sent = page.waitForRequest(
    (r) => r.url().includes('/rest/v1/rpc/workspace_command') && r.method() === 'POST',
  )
  await page.getByRole('button', { name: english.createCompany }).click()
  expect((await sent).postDataJSON()).toMatchObject({
    op: 'company',
    t: null,
    b: { name: 'Example Company' },
  })
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.goto('/admin/tenants')
  await expect(page.getByText('Example Company')).toBeVisible()
  await goto(page, 'Company owners')
  await expect(page.getByRole('row').filter({ hasText: 'Example Company' })).toContainText(
    'Unassigned',
  )
  await page.getByRole('button', { name: english.logout }).click()
  await expect(page).toHaveURL('/login')
  await login(page, 'owner')
  await expect(page).toHaveURL('/admin/dashboard')
  await expect(page.getByRole('button', { name: english.addCompany })).toHaveCount(0)
})
test('multiple memberships never show previous directory after switching', async ({ page }) => {
  await login(page, 'multi')
  await page.getByRole('button', { name: 'Kaveri Finance' }).click()
  await page.locator('a[href="/admin/customers"]').click()
  await expect(page.getByText('Anu K')).toBeVisible()
  await page.locator('.demo-switch').click()
  await page.getByRole('button', { name: english.workspace }).click()
  await page.getByRole('button', { name: 'Nilgiri Finance' }).click()
  await expect(page.getByText('Chitra S')).toBeVisible()
  await expect(page.getByText('Anu K')).toHaveCount(0)
})
test('direct unauthorized route, suspension and incorrect password', async ({ page }) => {
  await login(page, 'bad')
  await expect(page.getByText(english.invalidCredentials)).toBeVisible()
  await login(page, 'suspended')
  await expect(page.getByText(english.inactive)).toBeVisible()
  await page.getByRole('button', { name: english.logout }).click()
  await expect(page).toHaveURL('/login')
  await login(page, 'collector')
  await page.locator('a[href="/admin/assigned"]').click()
  await expect(page.getByText('Anu K')).toBeVisible()
  await page.goto('/admin/tenants')
  await expect(page.getByText(english.denied)).toBeVisible()
})
test('recovery and invitation use explicit one-time link flows', async ({ page }) => {
  await page.goto('/forgot-password')
  await page.getByLabel('Email address').fill('owner@example.test')
  await page.getByText(english.send).click()
  await expect(page.getByText(english.sent)).toBeVisible()
  for (const url of ['/reset-password', '/accept-invite']) {
    await page.goto(url)
    await expect(page.getByText(english.invalidLink)).toBeVisible()
    await page.goto(url + '#token_hash=valid')
    await page.getByLabel(english.newPassword, { exact: true }).fill('test-password-01')
    await page.locator('button[type=submit]').click()
    await expect(page.getByText(english.updated)).toBeVisible()
    await expect(page).toHaveURL(url)
  }
})
test('hosted invitation and recovery emails open isolated password forms', async ({ page }) => {
  // Fixture only. The mock Auth server handles all SDK calls here.
  const encode = (data: object) => Buffer.from(JSON.stringify(data)).toString('base64url')
  const access = [
    encode({ alg: 'HS256', typ: 'JWT' }),
    encode({ sub: id(1), exp: Math.floor(Date.now() / 1000) + 3600 }),
    'dGVzdA',
  ].join('.')
  for (const [kind, path] of [
    ['invite', '/accept-invite'],
    ['recovery', '/reset-password'],
  ] as const) {
    await page.goto(
      (kind === 'invite' ? '/' : path) +
        '#access_token=' +
        access +
        '&refresh_token=fixture&type=' +
        kind +
        '&token_type=bearer',
    )
    await expect(page).toHaveURL(path)
    await expect(page.getByText('owner@example.test')).toBeVisible()
    expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain('fixture')
    await page.getByLabel(english.newPassword, { exact: true }).fill('sample-pass-123')
    const updated = page.waitForResponse(
      (r) => r.url().endsWith('/auth/v1/user') && r.request().method() === 'PUT',
    )
    await page.locator('button[type=submit]').click()
    await updated
    await expect(page.getByText(english.updated)).toBeVisible()
    await page.goto('/')
    await expect(page).toHaveURL('/login')
  }
  await page.goto('/#access_token=invalid&refresh_token=fixture&type=invite')
  await expect(page.getByText(english.invalidLink)).toBeVisible()
  await expect(page).toHaveURL('/accept-invite')
})
test('six languages fit on mobile and persist on reload', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 })
  await page.goto('/')
  for (const [locale, translations] of Object.entries({
    en: english,
    ta: tamil,
    hi: hindi,
    kn: kannada,
    te: telugu,
    ml: malayalam,
  })) {
    await page.locator('select').selectOption(locale)
    await expect(page.getByRole('heading')).toHaveText(translations.welcome)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
  }
  await page.reload()
  await expect(page.getByRole('heading')).toHaveText(malayalam.welcome)
})
test('keyboard validation, password visibility and search', async ({ page }) => {
  await page.goto('/')
  await page.locator('#email').focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText(english.invalidEmail)).toBeVisible()
  await page.getByLabel(english.show).click()
  await expect(page.locator('#password')).toHaveAttribute('type', 'text')
  await login(page, 'owner')
  await page.locator('a[href="/admin/customers"]').click()
  await page.getByLabel('Search', { exact: true }).fill('Bala')
  await expect(page.getByText('Anu K')).toHaveCount(0)
  await expect(page.getByText('Bala D')).toBeVisible()
  await page.getByLabel('Search', { exact: true }).fill('xxxx')
  await expect(page.getByText(english.empty)).toBeVisible()
})

test('failed session revocation clears the stored credentials and workspace', async ({ page }) => {
  await login(page, 'owner')
  await page.locator('a[href="/admin/customers"]').click()
  await expect(page.getByText('Bala D')).toBeVisible()
  await page.route('**/auth/v1/logout**', (route) =>
    route.fulfill({ status: 400, json: { message: 'offline' } }),
  )
  await page.getByRole('button', { name: english.logout }).click()
  await expect(page.getByText('Bala D')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('finvas.session'))).toBeNull()
  await page.reload()
  await expect(page).toHaveURL('/login')
})
test('expired session refresh and rejected refresh', async ({ page }) => {
  await login(page, 'owner')
  await page.locator('a[href="/admin/customers"]').click()
  await expect(page.getByText('Bala D')).toBeVisible()
  const expire = () =>
    page.evaluate(() => {
      const key = 'finvas.session'
      const data = JSON.parse(sessionStorage.getItem(key)!)
      sessionStorage.setItem(
        key,
        JSON.stringify({ ...data, expires_at: Math.floor(Date.now() / 1000) - 60 }),
      )
    })
  await expire()
  const refresh = page.waitForRequest((request) =>
    request.url().includes('grant_type=refresh_token'),
  )
  await page.reload()
  await refresh
  await expect(page.getByText('Bala D')).toBeVisible()
  await expire()
  await page.route('**/auth/v1/token**', (route) =>
    route.fulfill({
      status: 400,
      json: { message: 'Expired refresh token', code: 'refresh_token_not_found' },
    }),
  )
  await page.reload()
  await expect(page.getByText('Bala D')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: english.welcome })).toBeVisible()
})

const click = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).first().click()
const field = (page: Page, name: string) => page.getByLabel(name, { exact: true }).first()
const goto = (page: Page, name: string) =>
  page.locator('nav').getByRole('link', { name }).first().click()
const owner = 'owner',
  collector = 'collector'
test('all three cloud menus render without demo controls or local demo storage', async ({
  page,
}) => {
  test.setTimeout(120000)
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  for (const [role, count] of [
    ['platform', 6],
    ['owner', 16],
    ['collector', 11],
  ] as const) {
    await login(page, role)
    await expect(page).toHaveURL('/admin/dashboard')
    const links = page.locator('.rail nav a')
    await expect(links).toHaveCount(count)
    for (let i = 0; i < count; i++) {
      const link = links.nth(i)
      const path = await link.getAttribute('href')
      await link.click()
      await expect(page).toHaveURL(path!)
      await expect(page.locator('main h1')).toBeVisible()
      await expect(page.getByText('Reset demo')).toHaveCount(0)
    }
    expect(await page.evaluate(() => sessionStorage.getItem('finvas.preview.v1'))).toBeNull()
    await click(page, english.logout)
    await expect(page).toHaveURL('/login')
  }
  expect(errors).toEqual([])
})
for (const [status, reason, expected] of [
  [429, undefined, 'Email rate limit exceeded (429)'],
  [422, 'restricted', 'does not allow this recipient'],
  [502, 'provider', 'check the mail logs'],
  [502, 'unexpected', 'Email delivery could not be confirmed'],
] as const) {
  test(`pending invitation reports ${status} ${reason ?? 'rate limit'} without replaying the request`, async ({
    page,
  }) => {
    let attempts = 0
    await page.route('**/functions/v1/invite-staff', (route) => {
      attempts++
      return route.fulfill({
        status,
        json: { delivery: 'pending', reason, message: 'private mail details' },
      })
    })
    await login(page, owner)
    await goto(page, 'Staff & assignments')
    await click(page, 'Invite staff')
    const label = 'Pending ' + (reason ?? 'limit')
    await field(page, 'Full name').fill(label)
    await field(page, 'Email').fill((reason ?? 'limit') + '@example.test')
    await click(page, 'Send invitation')
    await expect(page.getByRole('dialog').getByText('Invitation pending')).toBeVisible()
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText(expected)
    await expect(page.getByRole('dialog')).not.toContainText('private mail details')
    expect(attempts).toBe(1)
    await click(page, 'Close')
    await expect(page.getByText(label, { exact: true })).toBeVisible()
    await expect(page.getByText('Simulate acceptance')).toHaveCount(0)
  })
}
async function change(page: Page, staff: string) {
  await click(page, english.logout)
  await expect(page).toHaveURL('/login')
  await login(page, staff)
  await expect(page).toHaveURL('/admin/dashboard')
}
test('database workflow from product setup to audited reversal across staff sessions', async ({
  page,
}) => {
  test.setTimeout(150000)
  await login(page, owner)
  await goto(page, 'Loan products')
  await click(page, 'New product')
  await field(page, 'Product name').fill('Development product')
  await field(page, 'Installments').fill('10')
  await field(page, 'Flat rate per term (%)').fill('5')
  await click(page, 'Create product')
  await expect(page.getByText('Development product')).toBeVisible()
  await goto(page, 'Dashboard')
  await click(page, 'Add customer')
  await field(page, 'Full name').fill('Sample Borrower')
  await field(page, 'Phone').fill('0000000019')
  await field(page, 'Area').fill('Chennai')
  await click(page, 'Save customer')
  await goto(page, 'Customers')
  await expect(page.getByText('Sample Borrower')).toBeVisible()
  await field(page, 'Search').fill('Sample Borrower')
  await click(page, 'View')
  await click(page, 'New loan')
  await field(page, 'Principal (₹)').fill('12000')
  await expect(page.getByText('Schedule preview')).toBeVisible()
  await click(page, 'Save draft')
  await click(page, 'Approve')
  await click(page, 'Confirm')
  await click(page, 'Disburse')
  await field(page, 'Reference').fill('DEMO')
  await click(page, 'Confirm')
  await expect(page.getByRole('dialog').getByText('₹12,600').first()).toBeVisible()
  await click(page, 'Close')
  await change(page, collector)
  await goto(page, 'Loans')
  await field(page, 'Search').fill('Sample Borrower')
  await click(page, 'View')
  await click(page, 'Collect payment')
  await field(page, 'Amount (₹)').fill('150')
  await click(page, 'Review payment')
  await expect(page.getByText('₹12,450')).toBeVisible()
  await click(page, 'Confirm payment')
  await expect(page.getByText('Payment receipt')).toBeVisible()
  await click(page, 'Request correction')
  await field(page, 'Reason').fill('Incorrect amount')
  await click(page, 'Confirm')
  await expect(page.getByRole('dialog').getByText('Requested')).toBeVisible()
  await click(page, 'Close')
  await change(page, owner)
  await goto(page, 'Corrections')
  await click(page, 'Review')
  await click(page, 'Approve reversal')
  await click(page, 'Confirm')
  await expect(page.getByRole('dialog').getByText('Reversed')).toBeVisible()
  await click(page, 'Close')
  await goto(page, 'Ledger')
  await expect(page.getByText('Incorrect amount')).toHaveCount(0)
  const download = page.waitForEvent('download')
  await click(page, 'Export CSV')
  expect((await download).suggestedFilename()).toBe('finvas-ledger.csv')
  await goto(page, 'Audit log')
  await expect(page.locator('.directory').getByText('CSV exported').first()).toBeVisible()
  await change(page, 'platform')
  await goto(page, 'Reports')
  await expect(page.locator('.directory').getByText('₹12,600')).toBeVisible()
})

test('monthly vatti keeps principal intact after an interest-only collection', async ({ page }) => {
  test.setTimeout(100000)
  await login(page, owner)
  await goto(page, 'Loan products')
  await click(page, 'New product')
  await field(page, 'Product name').fill('Monthly vatti')
  await field(page, 'Frequency').selectOption('Monthly')
  await field(page, 'Installments').fill('3')
  await field(page, 'Repayment type').selectOption('flexible')
  await field(page, 'Interest calculation').selectOption('reducing')
  await field(page, 'Rate per period (%)').fill('2')
  await field(page, 'Default first due after (days)').fill('0')
  await field(page, 'Early settlement').selectOption('due_only')
  await field(page, 'Renewal').selectOption('offset')
  await page.screenshot({ path: 'test-results/vatti-product.png' })
  await click(page, 'Create product')
  const card = page.locator('.product').filter({ hasText: 'Monthly vatti' })
  await card.getByRole('button', { name: 'New loan' }).click()
  await field(page, 'Customer').selectOption('A1')
  await field(page, 'Principal (₹)').fill('10000')
  await expect(page.getByText('Schedule preview')).toBeVisible()
  await click(page, 'Save draft')
  await click(page, 'Approve')
  await click(page, 'Confirm')
  await click(page, 'Disburse')
  await field(page, 'Reference').fill('Test')
  await click(page, 'Confirm')
  await expect(page.getByRole('button', { name: 'Renew loan' })).toBeVisible()
  await click(page, 'Close')
  await change(page, collector)
  await goto(page, 'Collections')
  await field(page, 'Frequency').selectOption('Monthly')
  await page.setViewportSize({ width: 360, height: 800 })
  await click(page, 'Collect')
  await field(page, 'Payment type').selectOption('interest')
  await expect(field(page, 'Amount (₹)')).toHaveValue('200.00')
  await click(page, 'Review payment')
  await page.screenshot({ path: 'test-results/vatti-mobile.png' })
  await click(page, 'Confirm payment')
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Payment receipt')).toBeVisible()
  await expect(dialog.locator('dd').filter({ hasText: /^₹0$/ })).toBeVisible()
  await click(page, 'Close')
  await page.goto('/admin/loans')
  await click(page, 'View')
  await expect(page.getByRole('dialog').getByText('Principal outstanding')).toBeVisible()
  await expect(
    page
      .getByRole('dialog')
      .locator('dt')
      .filter({ hasText: 'Principal outstanding' })
      .locator('..'),
  ).toContainText('₹10,000')
  await click(page, 'Close')
  await page.goto('/admin/collections')
  await click(page, 'Add expense')
  await field(page, 'Amount (₹)').fill('50')
  await field(page, 'Note').fill('Trip fuel')
  await click(page, 'Review')
  await click(page, 'Confirm')
  await expect(dialog).toHaveCount(0)
  await click(page, 'Irrupu')
  await expect(page.locator('.cash-banner strong').first()).toHaveText('₹150')
  await click(page, 'Hand over cash')
  await field(page, 'Amount (₹)').fill('150')
  await field(page, 'Reference').fill('Morning shift')
  await click(page, 'Review')
  await click(page, 'Confirm')
  await expect(page.locator('.cash-banner strong').first()).toHaveText('₹0')
  await page.setViewportSize({ width: 1440, height: 940 })
  await change(page, owner)
  await goto(page, 'Irrupu')
  await expect(page.locator('.cash-review:has(table)')).toContainText('Morning shift')
  await click(page, 'Confirm receipt')
  await click(page, 'Confirm')
  await expect(page.locator('.cash-review:has(table)')).toHaveCount(0)
  await click(page, 'Cash movements')
  await expect(page.locator('tbody')).toContainText('Accepted')
})

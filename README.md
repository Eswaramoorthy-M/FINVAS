# FinVas

Staff-only loan and collection management for independent finance companies. The local demo lets you explore all three staff workspaces with fictional records. The [hosted development connection](#hosted-development-handoff) connects the same three workspaces to Supabase. Use only fictional loan and payment records in this environment. Customers have no sign-in.

## Run locally

Use Node 24 LTS (see `.nvmrc`) and npm. Dependencies are installed in the current workspace. For a fresh checkout run `npm ci` first.

```powershell
npm.cmd run dev -- --host 127.0.0.1
```

Open [the login screen](http://127.0.0.1:5173/login). For a local UI preview, set `VITE_LOCAL_DEMO=true` in the untracked `.env.development.local` file, leave both Supabase settings empty and restart Vite. This workspace already has the flag enabled. Choose a role on the sign-in screen, then sign out to try another. The demo uses fictional data and stores the selected staff identity in the current tab.

| One-click role | Manual sign-in email | Preview |
|---|---|---|
| Global Administrator | `global@example.test` | Company onboarding and suspension, owner invitations, platform reports, audit and settings |
| Tenant Super Administrator | `tenant@example.test` | Staff assignments, customers, loan products, approvals, disbursements, collections, corrections, ledger, reports and settings |
| Collection Administrator | `collector@example.test` | Assigned borrowers, loan details, collection queue, overdue installments, payments, receipts, corrections and personal reports |

The local demo password is `FinVasDemo1!`. Never use real credentials in the demo. Recovery and invitations require Supabase. The demo adapter loads only on loopback hosts in development. Setting either Supabase variable disables the demo. With neither a demo nor Supabase configured, form submission shows a setup message. Production builds exclude demo accounts.

### Try the connected demo

1. Choose **Tenant Super Administrator**. Add a customer and keep Ravi Raj as the collector. Open the customer from **Customers**, create a loan, preview the schedule, save the draft, approve it and confirm disbursement.
2. Use **Demo** in the header to switch to **Collection Administrator**. Find the new borrower in **Loans** or use **Collections → All** for loans whose first payment is still in the future. Record a partial payment, check its allocation, confirm it and print the receipt.
3. Request a correction on the receipt. Switch back to **Tenant Super Administrator** and review it under **Corrections**. Check the balance, ledger, audit history and CSV report.
4. Switch to **Global Administrator** to see updated company totals. The tenant and collector accounts work with Kaveri. Other companies use sample totals. Invitations and disbursements are simulated and never send mail or money.

Use one tab throughout. Refreshing or switching roles preserves the demo records in session storage. **Demo → Reset demo** restores the starting records in that tab. Use fictional information only.

Select **Tenant Super Administrator → Loan products → New product** to configure daily, weekly, monthly or custom collection rules. See [Configurable vatti products](docs/configurable-vatti-products.md) for examples, constraints and the rollout plan. Existing sample agreements keep their flat-term rules. Use fictional data only.

### Irrupu (இருப்பு)

- A collector can select **Add expense** from Collections or Irrupu. Record the payment method, category, amount and purpose. Enter a payment reference for UPI and bank transfers. Only cash expenses reduce physical cash.
- Choose **Hand over cash** and enter the amount and a reference. FinVas reserves that amount. The tenant admin selects **Irrupu → Pending handovers → Confirm receipt** after counting the money. A declined handover restores the collector’s available amount.
- An admin can select **Add cash** to enter an opening balance once or an external deposit with a reference. Never enter a collector handover as a deposit. Approved handovers already credit the company.
- For example, a ₹1,000 cash collection and a ₹100 cash expense leave ₹900. Submitting ₹800 leaves the collector ₹100 available. Confirmation adds ₹800 to company cash. A new loan with a ₹750 net cash disbursement then leaves ₹50 of those funds in the company.
- The top balances include all recorded dates. The date and staff filters below apply to activity. Cash, bank and UPI channels show collections after reversals and expenses. Bank and UPI totals show recorded flows, not account balances. No money moves through an external provider.
- The demo seeds a fictional ₹1,00,000 company deposit on a fresh start. Saved demo sessions retain their records. For existing development data reconcile earlier recorded cash disbursements and receipts before entering opening cash. Cash is calculated from all recorded transactions.




[Desktop login](docs/previews/login-1366.png) · [Mobile login](docs/previews/login-360.png) · [Platform](docs/previews/global-dashboard.png) · [Tenant](docs/previews/dashboard.png) · [Collector](docs/previews/collections-mobile.png)

## Structure and decisions

| Location | Purpose |
|---|---|
| `src/app` | Routing, session lifecycle and the only adapter wiring point |
| `src/features/auth/domain` | Staff roles, identity, access errors and workspace types |
| `src/features/auth/application` | AuthPort, AccessPort and use cases that can run without a browser |
| `src/features/auth/presentation` | Sign-in, recovery, invitation acceptance and role-specific workspace |
| `src/features/workspace` | Shared staff screens, loan model, workspace port, localized controls and demo operations |
| `src/infrastructure/demo` | Local sign-in and session-storage adapters with sample records |
| `src/infrastructure/supabase` | Supabase SDK, session handling, validated provider responses and mapping |
| `src/components`, `src/i18n`, `public` | shadcn/ui, brand, six dictionaries, India formatters, original artwork and Cloudflare Pages headers |
| `supabase` | Auth settings, five database migrations and the invite-staff Edge Function |
| `tests` | Architecture tests, component tests, shared adapter contracts, PostgreSQL policies and Playwright |
| `docs/previews` | Local renders with synthetic directory data |

A single Vite project keeps the current deployment simple. Application interfaces isolate provider behavior. A future HTTP adapter can replace Supabase when separating the backend. Review Oracle at the agreed usage threshold using measured workload. The database migration will require equivalent access controls and reconciliation. See [the project guide](SKILL.md) for naming rules and future financial requirements.

The exact runtime and developer dependency versions are in [package.json](package.json), with transitive dependencies in [package-lock.json](package-lock.json). Run `npm.cmd ls --depth=0` for the installed inventory. Recharts powers the development dashboard.

## Verify

```powershell
npm.cmd run lint
npm.cmd run typecheck
npm.cmd run check:architecture
npm.cmd test
npm.cmd run test:db
npx.cmd playwright install chromium --only-shell
npm.cmd run test:e2e
npm.cmd run test:demo
npm.cmd run build
npm.cmd audit
```

The architecture and database scripts run subsets of the Vitest suite. The database suite runs the real SQL in disposable PGlite PostgreSQL with a test-only Auth schema and simulated identities. Browser tests launch an isolated Vite server on port 5186, use fictional credentials and route the workspace SDK calls into the same SQL migrations running in PGlite. No Docker, permanent Supabase CLI installation, real email or cloud database is required for these tests.

## Hosted development handoff

### Cloudflare Pages

[Open the hosted staff login](https://finvas-dev.pages.dev/login). This development site uses FINVAS. Only fictional development data belongs here. Cloudflare hosts the compiled files and Supabase handles authentication and data. Pushing to [GitHub](https://github.com/Eswaramoorthy-M/FINVAS) does not redeploy this Cloudflare Pages Direct Upload site.

To update it, check that `.env.supabase.local` contains the FINVAS URL and publishable key. Use the signed-in Cloudflare account that owns `finvas-dev`. From the project root run the following in PowerShell.

```powershell
npm.cmd run build -- --mode supabase
if ($LASTEXITCODE -eq 0) {
  npx.cmd --yes wrangler@4.177.0 pages deploy dist --project-name finvas-dev --branch main --commit-dirty=true
}
```

Only upload `dist`. The default build does not load `.env.supabase.local`. Check that the hosted login and deep links load, a signed-out request to `/admin/overdue` returns to login, and demo login options are absent.

### Run against Supabase alongside the local demo

Keep the demo in `.env.development.local` and put the project URL and publishable key from [the example](.env.example) in the ignored `.env.supabase.local` file. Run `npm.cmd run dev:supabase` to launch [Supabase sign-in](http://127.0.0.1:5174/login) separately. This keeps the demo on port 5173 and its sample data in the browser. The Supabase session requires a provisioned staff account and the workspace tables. Use the corresponding port when configuring development Auth redirects.

### FINVAS development database

The [FINVAS dashboard](https://supabase.com/dashboard/project/mbrdejiprlgpefynqhqi) belongs to FIN in `eu-west-1`. The first five [migrations](supabase/migrations) describe the original hosted development setup. The [configurable products](supabase/migrations/20261225104758_configurable_vatti_products.sql) and [Irrupu](supabase/migrations/20261225140709_collector_irrupu.sql) migrations are pending on the hosted project. They create 20 RLS-enabled tables. Private functions check role, membership and assignment on every command. The browser calls scoped read and command functions using its signed-in session. The 12 private tables have no direct browser grants. Never load `tests/database/fictional.sql` into a hosted database. Regenerate [provider types](src/infrastructure/supabase/database.types.ts) from the public schema after schema changes.

Public signup and anonymous sign-in are off. Email confirmation is on and the minimum password length is 12. The [hosted Auth settings](https://supabase.com/dashboard/project/mbrdejiprlgpefynqhqi/auth/url-configuration) use `https://finvas-dev.pages.dev` as the Site URL and allow `/reset-password` and `/accept-invite` on both that origin and `http://127.0.0.1:5174`. Keep [local Auth settings](supabase/config.toml) separate. The initial platform administrator was invited through the dashboard and mapped by Auth UUID. Subsequent staff invitations use the authorized [invite-staff function](supabase/functions/invite-staff/index.ts). The authenticated sender supplies only an invitation ID. The function checks Auth and resolves the recipient through the database before sending. No privileged key belongs in the frontend.

New invitations open the Cloudflare site by default. Older links pointing to loopback need the local server on port 5174. Check the displayed email address, set a password and sign in. Supabase's built-in email templates return session fragments. The app clears the fragment and handles the session in memory outside the main workspace. It also supports the following links if [custom templates](https://supabase.com/docs/guides/auth/auth-email-templates) are enabled later.

- Invite staff with `{{ .SiteURL }}/accept-invite#token_hash={{ .TokenHash }}`
- Recover passwords with `{{ .SiteURL }}/reset-password#token_hash={{ .TokenHash }}`

### Test the connected workflow

1. Sign in as Global Administrator. In **Companies**, add a fictional company. Enter the owner name and email together to send an invitation now, or use **Company owners** later. An accepted replacement owner supersedes the current one.
2. Sign in with the verified invited email within seven days. **Staff & assignments** lets the tenant owner invite collectors. An existing verified user can sign in again to pick up an invitation. A customer contact address never creates an account.
3. Create and assign a customer. Configure a loan product, preview its schedule, save a draft, approve and disburse it. These actions create persistent development records. No funds are transferred.
4. As the assigned collector, open **Collections → All**, record a test payment, check the receipt and request a correction. As the owner, approve or decline the correction. Compare the ledger, daily totals, reports, CSV and audit log. The platform role sees aggregate totals.
5. The app refreshes after a successful command, on focus and at 30-second intervals. Use the header account menu for switching between granted memberships. The demo role switch and reset controls are unavailable on the cloud connection.

Supabase's [built-in SMTP service](https://supabase.com/docs/guides/auth/auth-smtp) restricts delivery to project team addresses. Configure custom SMTP before inviting other addresses. If email delivery fails, the invitation stays pending. Check Auth email settings before resending. For a pending collector use **Manage → Send invitation**. Use **Company owners → Manage** for an owner.

### Resend SMTP setup

The Pages address can remain the web app URL. To send to staff, [verify a sending domain in Resend](https://resend.com/docs/dashboard/domains/introduction) using DNS records you control. The shared `pages.dev` address cannot provide those records. Resend's test sender only delivers to the account owner.

Once verified, create a sending-only key scoped to that domain. In [FINVAS Auth SMTP](https://supabase.com/dashboard/project/mbrdejiprlgpefynqhqi/auth/smtp), use a sender on the verified domain, display name `FinVas`, host `smtp.resend.com`, port `465`, username `resend` and the key as the SMTP password. Follow the [Resend setup guide](https://resend.com/docs/send-with-supabase-smtp). Keep the key out of Vite, Git and browser code. Disable link tracking for authentication emails. Verify invitation and recovery delivery with an authorized test recipient.

The invitation dialog displays a safe reason when delivery fails. HTTP 429 means the email rate limit was reached. Wait before resending. The saved invitation can be managed without recreating the company or staff record.

### Development lending only

The original flat-term migration leaves `finvas_private.configuration.development_lending` off by default. It is enabled only for this FINVAS development project. Loans retain their product version. Legacy schedules use flat interest per full term, half-up rounding to paise and a final-installment remainder. Monthly dates keep their original anchor and clamp to month end when needed. No fees, holiday shifts or rebates apply. Partial and early payments allocate oldest first and principal before interest. Overpayments are rejected. A reversal records a new negative ledger entry and recomputes the cumulative allocation. The original receipt remains available.

Do not use this financial model with real records. For deployment, agree production rules, configure SMTP and verify production callbacks, verify the two-tenant matrix with actual staff identities, and test backups, rollback and concurrency. The current read API returns the authorized workspace in one response. Review server-side pagination and reporting as volumes grow.

See [the roadmap](PROJECT_PLAN.md) and [the security review](security_best_practices_report.md).

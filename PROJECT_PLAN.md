# FinVas implementation roadmap

## Current handoff

**Hosted development is connected.** FINVAS has five migrations applied, 20 RLS-protected tables, an invited platform administrator, and an audited company creation workflow. See [the development setup](README.md#hosted-development-handoff) and [the authentication review](security_best_practices_report.md). The [Cloudflare Pages development site](https://finvas-dev.pages.dev/login) uses Direct Upload. Local servers are optional.

The cloud and [local demo](README.md#try-the-connected-demo) share the staff workspace UI. The cloud uses authorized database operations for all three roles. The standalone demo keeps fictional records in tab storage. The hosted lending configuration is for development tests only.

| Check | Outcome |
|---|---|
| ESLint, strict TypeScript, architecture rules and production build | Passed. Rollup ignored two misplaced optimization comments in Zod and flagged the 579 kB workspace chunk. |
| Vitest | 43 passed, covering adapter contracts, PostgreSQL policies, company creation, architecture, components, formatting, sample schedules, payment access and reversals. |
| Playwright | 15 passed with local authentication fixtures and PostgreSQL, including all three role menus, invitation handling and a loan through reversal. Five more passed in the separate demo suite. |
| Dependency and bundle review | npm audit reported zero known vulnerabilities. No credentials or fixture accounts included in the production build. |

**Remaining checks** include hosted browser sign-in and recovery, custom SMTP for non-team addresses, hosted cross-tenant verification with real staff identities, and production decisions for loan rules and reconciliation. The later milestones below describe production readiness. Development-only commands are already wired for the current screens.

Start with [the kickoff prompt](START_PROMPT.md). Use [SKILL.md](SKILL.md) for business and architecture decisions and [SETUP_PLAN.md](SETUP_PLAN.md) for the first milestone. This roadmap follows the seven phases in section 11 of the guide. Phases 1 and 2 together deliver the first milestone.

## How to use the skills

| Work | Skills and expected result |
|---|---|
| Every feature | `finvas-project` defines the business terms, tenant boundaries, naming and tests. |
| Screen design | `frontend-design` establishes layout, typography and visual hierarchy. `shadcn` guides accessible reusable controls. Check a narrow phone and a desktop before accepting a screen. |
| React implementation | `vercel-react-best-practices` guides Vite-compatible routing, loading, rendering and caching. Keep the application usable while a request is pending. |
| Database and identity | `supabase` and `supabase-postgres-best-practices` guide Auth, migrations, grants, RLS, transactions and indexes. Verify the implementation with real test identities. |
| Security review | Use `security-best-practices` for a focused TypeScript and React review of the authentication milestone and release candidate. Record findings and retest fixes. |

## Delivery sequence

### 1. A working frontend without cloud credentials

- [x] Scaffold a single React, Vite and strict TypeScript application in the current project. Preserve the guide, plans, installed skills and existing work. Add npm scripts, lint, import checks, tests and an example environment file.
- [x] Build the mobile-first sign-in screen, password visibility control, recovery entry point, language selector, loading state and accessible validation. Use the six languages in the guide. Keep text in translation resources.
- [x] Implement the sign-in and workspace use cases through `AuthPort` and `AccessPort`. Test these with in-memory adapters and fictional accounts. Keep those adapters out of production. Missing configuration must produce a setup message with no route into private data.

**Verify** — Run the frontend locally, test keyboard navigation and long translations at 360 px and desktop sizes, and confirm a forbidden dependency fails the import check. Run use-case tests with no provider credentials.

### 2. Staff email login and authorized workspaces

- [x] Verified the FINVAS development target, inspected existing objects, applied migrations and generated the client types. Kept development fixtures separate.
- [x] Implement all eight tables, a verified-subject lookup, assignment and tenant policies, audit triggers and restricted grants in one local migration. Verify on disposable PostgreSQL. Browser users have no grants to provision accounts or issue invitations.
- [x] Disabled public signup, confirmed anonymous sign-in is off and sent the platform administrator invitation from the hosted dashboard. Role-controlled invitation issuance belongs to Phase 3.
- [x] Wire email and password login, SDK-managed JWT refresh, invitation acceptance, recovery and sign-out. Restore the session before rendering private pages. Handle multiple workspaces, unavailable memberships and suspension. Clear private cached data when access changes.
- [x] Show the first useful read-only view for each of the three company roles. Test two fictional tenants, including two customers in one tenant with different assignments. Keep customer self-service out of this release.

| Identity | Must be able to | Must be prevented from |
|---|---|---|
| Platform owner | View and administer tenant records | Granting platform access through public signup or self-editable metadata |
| Tenant owner A | View customers belonging to A | Reading or changing tenant B through a URL, SDK query or RPC |
| Collection admin A | View assigned customers in A | Accessing an unassigned customer or retaining access after reassignment |
| Non-staff identity matching a customer email | Receive no company workspace | Accessing customer records or gaining membership through contact details |
| Suspended staff member | Reach an access unavailable screen | Reading protected tenant records with a previously issued session |

**Verify** — Run the same sign-in and workspace contract tests against both adapter implementations. Test UI routing and direct database access separately. Review session handling and browser secrets. A working test adapter alone does not complete this milestone.

### 3. Tenant and customer administration

- [x] Implemented audited tenant creation for the platform owner. Verified the hosted insert inside a rolled-back transaction.
- [x] Connected company status, owner and staff invitations, customer onboarding and collector assignments. Delivery to non-team addresses needs custom SMTP.
- [ ] Register customers with or without contact email. Verify that saving a customer never creates an account, sends an invitation or grants access. Audit changes to staff access, assignments and tenant status.

**Verify** — Onboard two businesses end to end. Reassign one customer, suspend a membership and suspend a tenant. Confirm each change takes effect on the next protected request and clears stale UI data.

### 4. Loan products and disbursement

- [ ] Collect approved examples for daily, weekly, monthly and custom products. For each, record principal, rate and period, calculation method, first due date, term, holidays, rounding and expected installments. Confirm partial payment, allocation, prepayment and overdue policies before implementing those behaviors.
- [ ] Build tenant-specific product versions, server-calculated schedule previews, approval and atomic disbursement. Preserve the agreed version and dates. Use exact decimal arithmetic and tenant business dates.

**Verify** — Match approved examples, including month-end and leap-year cases. Check that installment principal equals the disbursed amount, retries cannot disburse twice and later product edits leave existing loans unchanged.

### 5. Collections, receipts and reconciliation

- [ ] Deliver the assigned daily queue, overdue filters, payment confirmation, permitted partial payments, printable receipts and correction requests.
- [ ] Record the payment, allocations, unique receipt, ledger entries and audit event in one authorized transaction. Preserve the original record when reversing a payment.

**Verify** — Test a double tap, a network retry, simultaneous payments and a failed write. Reconcile receipts, allocations and balances. Confirm unauthorized corrections fail and approved reversals remain traceable.

### 6. Staff dashboards, customer history and reports

- [ ] Show authorized staff each customer's active loans, installment schedules, next payment, outstanding balances, payment history and printable receipts. Show collection admins assigned work and tenant owners scoped totals. Give the platform owner authorized aggregate views.
- [ ] Add report filters, accessible charts and CSV exports. Apply identical access rules to on-screen data, downloads and printed receipts. Finish all six translations and check Indian currency grouping and tenant-local dates.

**Verify** — Trace report totals back to the ledger and test export scope with every role. Check mobile collection entry, printed receipts, empty states and language persistence.

### 7. Release readiness

- [ ] Run lint, type checks, architecture checks, unit tests, adapter contracts, database policies, concurrency tests, Playwright journeys and a production build. Record failures and untested paths.
- [ ] Review browser secrets, privileged access, audit logs, email delivery, environment isolation and recovery. Rehearse a restore and rollback with fictional data. Verify Cloudflare Pages deep links, Auth redirects and sign-out on an authorized preview.
- [ ] Resolve outstanding business and compliance decisions in section 13 before live lending. Keep real customer records out of development. Treat production deployment as a separate authorized action.

**Verify** — Record the tested revision, environment, migration state, recovery result and remaining risks. Release only after the owner approves production use.

## Future separation

Keep one project today. Maintain application-owned contracts and test fixtures for identity, access, money, dates, errors and retries. When separate deployments are needed, introduce a versioned HTTP API and prove one read flow against the existing database before migrating writes. Keep the same behavior tests for a replacement backend.

Review Oracle after usage exceeds 70 users. Clarify the user metric and compare measured workload, latency, costs and maintenance. If selected, rehearse the transfer and verify equivalent tenant enforcement, transactions, financial reconciliation and rollback before switching traffic.

## Resume work

At each handoff, mark only verified checklist items complete. Record the commands run, outcomes, blocked checks and the next unfinished item. Use this prompt in a later chat.

> Use the FinVas project skill. Read SKILL.md, PROJECT_PLAN.md and SETUP_PLAN.md. Compare the checklist with the actual workspace. Resume the first unfinished phase, preserve existing work, run its verification steps and update the checklist. Report any decision that requires my input.

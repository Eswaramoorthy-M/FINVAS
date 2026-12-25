---
name: finvas-project
description: Build, extend, and review FinVas, a staff-only, multi-tenant Indian loan and collection management application. Use for architecture, database migrations, authentication, access control, customer records, loan products, repayment scheduling, collection workflows, multilingual UI, testing, and deployment.
---

# FinVas — Project Development Skill

## 1. Product objective

Build a responsive web application for small finance businesses to manage money lent to customers and track repayment collections. Start with approximately 10 daily active users. Use Clean Architecture in one project now so the frontend, backend, identity provider and database can evolve independently. Review an Oracle Database migration when usage exceeds 70 users. See section 11 for the separation and migration plan.

Support multiple independent finance businesses (tenants) in one application. Each tenant manages its own staff, customers, loan products, disbursements, repayment schedules, collections and reports. Do not build a personal expense tracker or a banking/payment gateway integration as part of the initial scope.

## 2. Approved technology stack

| Layer | Technology |
|---|---|
| Frontend | React, TypeScript (strict mode), Vite |
| UI | Tailwind CSS, shadcn/ui, accessible reusable components |
| Routing | React Router |
| Server state | TanStack Query |
| Client state | Zustand when shared client state is necessary |
| Forms | React Hook Form and Zod |
| Localization | i18next and react-i18next |
| Reports and charts | Recharts, export to CSV initially |
| Database | Supabase PostgreSQL |
| Authentication | Supabase Auth |
| Authorization | PostgreSQL Row Level Security (RLS), database permissions, and verified server-side role checks |
| Data access | Application-owned interfaces implemented by Supabase adapters with private generated types |
| Privileged operations | PostgreSQL transactional functions/RPC and Supabase Edge Functions as appropriate |
| File storage | Private Supabase Storage buckets where required |
| Frontend hosting | Cloudflare Pages; GitHub-based deployment |
| Tests | Vitest, React Testing Library, Playwright, SQL/RLS integration tests |

Use a single React application with a protected staff workspace. Customer self-service is outside the current release. Do not introduce ASP.NET Core, separate microservices, or additional paid infrastructure without approval. Keep development, test and production configurations separate. Treat free-tier hosting as a starting point, not an uptime or backup guarantee.

## 3. Roles and tenant boundaries

Only the platform owner and authorized company staff can use FinVas. Use exactly three sign-in roles. Persist these stable identifiers separately from translated display names.

| Role identifier | Display name | Scope | Responsibilities |
|---|---|---|---|
| `platform_owner` | Global Administrator | All tenants | FinVas owner; onboard, activate, suspend and manage tenants, designate tenant owners, manage platform settings and review platform-wide reports and audit logs. |
| `tenant_owner` | Tenant Super Administrator | Own tenant only | Manage tenant settings, loan products, collection plans, staff, customer onboarding, approvals, tenant reports and access permissions within their tenant. |
| `collection_admin` | Collection Administrator | Own tenant; assigned customers by default | Register and service authorized customers, view assigned repayment schedules, record collections, issue receipts and request corrections. Report access must respect the configured scope. |

- Disable public signup. Bootstrap the platform owner through a controlled administrative process and keep that account separate from ordinary tenant accounts.
- Only the platform owner can create tenants and invite tenant owners. Tenant owners can invite collection admins for their own tenant. Customer registration is a staff data-entry workflow.
- Do not infer role from route, local storage, user-editable metadata or client-supplied tenant IDs. Resolve authorization from trusted, active membership records on the database/server.
- Enforce assignment-level access for collection admins by default. Any wider tenant-level visibility must be explicitly granted by the tenant owner and audited.
- Keep customers as tenant-owned borrower records. Creating or editing a customer must never provision a login, send an invitation, grant a role or link a contact address to an identity. A customer can be registered without an email address.
- Audit privileged global access to tenant financial records. Prevent tenants from changing global roles or administering other tenants.

## 4. Staff workspace and navigation

### Admin panel (`/admin/*`)

Render the same shell with role-appropriate modules; never use menu visibility as the only authorization check.

- Global administrator: platform dashboard, tenants, tenant owners, platform activity, tenant status and audit logs.
- Tenant super administrator: tenant dashboard, staff and assignments, customers, loan products, loan creation/approval, disbursements, repayment schedules, collections, Irrupu, reports, settings and audit history.
- Collection administrator: today's assigned collections, customer list, customer loan details, overdue installments, recording and reviewing payments, receipts, own Irrupu and permitted reports.

### Customer records inside the admin panel

Authorized staff can open a customer record to review loan terms, repayment schedules, balances, upcoming payments and payment history. Staff can print receipts for customers. Enforce tenant and assignment scope on every detail view and print action. Do not build customer-facing routes or public receipt links.

Use mobile-first layouts, keyboard-accessible controls, clear error/loading/empty states, readable tables, and quick collection entry for staff using phones. Confirm irreversible financial operations and prevent accidental duplicate submissions.

## 5. Localization and India defaults

- Support a language selector on the sign-in screen and in the staff workspace. Persist the preference per authenticated user with a browser fallback before login.
- Initially provide English, Tamil, Hindi, Kannada, Telugu and Malayalam; make additional languages configurable without redesigning features. Use separate translation dictionaries, not hardcoded UI strings. Add complete translations and fallback to English when a key is unavailable.
- Use INR (`INR`, ₹), Indian numeric grouping and an `Asia/Kolkata` default tenant timezone. Store timestamps in UTC; derive business dates using the tenant's configured timezone. Store due dates as business-calendar dates rather than UTC timestamps.
- Allow tenant display formats and business-day settings. Do not translate entered customer names or financial amounts. Use localized labels and clear, unambiguous date formats.

## 6. Core domain: loan products and collection schedules

Treat a **loan product** as a versioned configuration and a **loan** as an individual agreement attached to one customer. A tenant can define as many named products as required, including several products with the same repayment frequency and different interest terms.

### Product configuration

Require an explicit, validated setup for:

- Product name/code, description, active status, and tenant.
- Collection frequency: `daily`, `weekly`, `monthly`, or `custom`.
- Collection pattern: daily interval, eligible weekdays, weekly interval/weekday, monthly interval/day-of-month or month-end, or a validated custom date/interval pattern. Support tenant-approved skipped days and holidays using an explicit adjustment policy.
- Interest rate, rate period (for example yearly or per agreed term), and interest calculation method (`flat`, `reducing_balance`, or another explicitly approved method). Never interpret an unspecified rate period or method.
- Term definition: installment count and/or duration. Define permitted principal ranges, installment amount rules, rounding policy, and first collection date/offset.
- Explicit options for fees, grace period, overdue handling, partial payments, early closure and payment allocation. Keep fees and penalties disabled until approved and configured; never invent rates or charges.

Validate impossible configurations (zero/negative term, invalid intervals, incompatible date choices, unsupported interest rules). Product changes apply to future loans only. Preserve old versions for existing loans; do not retroactively alter agreed schedules.

### Loan lifecycle

Use controlled transitions: `draft` → `approved` → `active` (after confirmed disbursement) → `closed` when reconciled. Support `cancelled` before disbursement and a separate, authorized write-off workflow only if approved. Track delinquency as a calculated condition, not an arbitrary manual status change.

1. Select a tenant customer and product version; enter principal, relevant dates and terms.
2. Calculate and preview the full repayment schedule, breakdown of principal/interest/approved charges, total repayable, number of installments and first/last collection date.
3. Require authorized approval and record disbursement amount/date/reference/method. Snapshot the applied product terms and create the agreed installment schedule atomically with activation; do not confuse disbursement with a repayment.
4. Present a collection queue for installments due today and unpaid overdue installments, filtered by staff assignment and tenant business date.
5. Record collections, allocate amounts to installments under the agreed allocation policy, issue a uniquely numbered receipt and update balances consistently.
6. Close only when outstanding amounts and reconciliation rules are satisfied. Preserve the complete historical record.

### Schedule and calculation rules

- Generate schedules on the authoritative server/database side. Preview in the UI; validate before saving. Define due dates in the tenant timezone.
- Explicitly handle month-end and leap-year behavior, skipped collection days, rescheduled dates, partial payment, missed payment and multiple installments paid together. Reject ambiguous product definitions rather than guessing.
- Store agreed installment date, installment number, principal due, interest due, approved charges due, and total due; derive paid/pending/overdue status from allocations and business date.
- Treat money as exact decimal values: use PostgreSQL `numeric` with suitable precision/scale or integer paise. Use decimal-safe arithmetic in TypeScript; do not use binary floating-point arithmetic for financial calculations. Store rates separately with sufficient decimal precision.
- Implement documented, deterministic rounding and ensure the sum of principal installments exactly equals the disbursed principal. Reconcile the final installment according to the approved policy. Do not round intermediate balances arbitrarily.
- Do not choose flat versus reducing-balance formulas, interest period conversion, holiday adjustment, prepayment rebates, allocation order, or penalty rules silently. Obtain business approval for those rules, then implement and test them using known examples.

### Configurable vatti agreements

- Use the [product rules and examples](docs/configurable-vatti-products.md) for the current development workflow. Each tenant owner chooses the rules per product version. Preserve agreements when products change, including older flat-term versions.
- Cover daily, weekly, monthly and custom intervals, skipped dates, grace, partial payments, manual principal/interest allocation, advance payments, extensions, early settlement and renewal. Test paise and rupee rounding, flat full-term or per-cycle rates, reducing interest, interest-only terms and flexible principal independently.
- Use the actual net amount for the payment to the borrower. Deduct upfront interest and any previous agreement payoff exactly once. Renewal offsets are noncash, and missed visits generate no payment. Never count either in collector funds.

## 7. Collections, receipts, and financial integrity

- Record who collected the amount, the customer/loan, amount, actual payment date, recorded timestamp, method (e.g. cash, UPI, bank transfer), reference if applicable, and an optional note. Recording a method is not a payment gateway integration.
- Support partial payments and one collection covering multiple installments when permitted. Show unpaid amounts, amount paid, and any unapplied amount clearly. Reject unsupported overpayments; do not silently lose or auto-refund them.
- Use a single authorized database transaction for recording a payment, inserting its allocations and financial entries, creating its receipt, and updating any derived state. Lock relevant records and enforce idempotency to prevent duplicate collection and race conditions.
- Maintain an append-only financial ledger or equivalent immutable financial event history. Distinguish principal disbursement, principal collected, interest collected, fees, reversals and approved adjustments. Compute authoritative balances from the ledger/allocations, not UI-entered totals.
- Never hard-delete posted payments, disbursements, receipts, or schedules. Use authorized, auditable reversal/correction flows with reason, actor, timestamp and reference to the original event. Require tenant-owner approval for collection corrections by default.
- Generate tenant-scoped unique receipt numbers under a database uniqueness constraint. Provide a printable receipt including tenant, customer, loan reference, amount, date, payment method, and remaining balance.
- Separate scheduled repayment amounts, actual cash collected, principal outstanding, interest earned/collected and overdue amounts in reports; never label them interchangeably.

### Irrupu (இருப்பு) and the rotation of cash

- Provide the Irrupu screen at `/admin/irrupu` to collection administrators and tenant owners only. Add expense entry during collection. A field expense belongs to its authenticated staff member and tenant. It must never change a customer's loan or receipt.
- Record a positive amount in paise, tenant business date, category, payment method, purpose and reference. Digital expenses require a reference. Keep cash, bank transfer and UPI as separate channels. Show received payments, reversals, expenses and net amounts for each period and staff scope.
- Collector cash available = cash receipts less receipt reversals, net cash expenses and all pending or accepted cash handovers. Show only the collector's own figures. Receipt totals after reassignment must not expose former customer details.
- A collector can submit at most their available physical cash. Reserve it immediately. Only the tenant owner can confirm physical receipt or decline with a reason. On acceptance credit the company once. On decline release the reservation. Never count transfers as new collections.
- Company cash available = one opening entry plus external cash deposits, confirmed handovers and direct owner cash receipts, less owner cash reversals, owner cash expenses and the net amount of cash loans actually disbursed. Exclude reversed entries. Opening cash and deposits require a reference and must not duplicate a handover. Bank transfers and UPI never increase physical cash.
- Check the live company balance inside the locked disbursement transaction. Reject insufficient cash and roll back all linked changes, including renewal offsets. Record an opening balance, external cash deposit or confirmed handover before retrying. Do not restrict digital disbursements using the cash balance.
- Separate the lifetime available balance from period reports. Use the original day for payments and the correction day for reversals. Preserve the original records. Require review before posting, tenant-owner authorization and a reason for reversals, immutable identifiers, actor, audit history and idempotent retries. Disable direct client table access and compute permissions and business dates on the server.
- Test cross-tenant and role denial, insufficient cash, stale dates, duplicate requests, double approval, rejection, expense reversal, digital channels and a complete collection → expense → handover → confirmation → re-lending cycle on a narrow screen. Use fictional development records until production approval.

## 8. Database design baseline

Design normalized tables with UUID primary keys, timestamps and appropriate foreign keys. Add tenant-scoped uniqueness constraints and indexes for common access patterns. Tenant-owned records must carry `tenant_id`; use composite foreign keys or equivalent enforced constraints so related records cannot belong to different tenants. Prefer status/deactivation for master records that have financial history.

| Table/entity | Purpose |
|---|---|
| `tenants` | Tenant business identity, status, locale, timezone, settings |
| `profiles` | Stable FinVas user ID and language preference |
| `auth_identities` | Restricted mapping from verified identity provider and subject to the FinVas user ID |
| `platform_roles` | Controlled global role assignments |
| `tenant_memberships` | Staff profile, tenant, role restricted to `tenant_owner` or `collection_admin`, active status and scoped permissions |
| `customers` | Tenant-owned borrower details and minimal contact information, independent of authentication |
| `customer_assignments` | Customer-to-collection-admin assignments |
| `loan_products`, `loan_product_versions` | Named product and versioned interest/collection configuration |
| `tenant_calendar` | Configured non-collection dates/holidays and adjustment settings |
| `loans` | Customer agreement, approved terms snapshot, principal and dates |
| `disbursements` | Confirmed money released, method and reference |
| `repayment_installments` | Immutable agreed schedule and due amount breakdown |
| `collections` | Recorded payments, actor, status and idempotency key |
| `collection_allocations` | Amounts applied to installments and balance components |
| `receipts` | Tenant-unique receipt references |
| `financial_entries` | Immutable financial event entries and originating transaction |
| `audit_logs` | Security-sensitive, administrative and financial event history |

Use migration files under `supabase/migrations/`. Include constraints, indexes, functions, RLS policies and seed data explicitly. Generate `src/infrastructure/supabase/database.types.ts` from the actual schema. Keep demo seeds fictional and separate from live financial data. Never reset or modify a live database without explicit authorization.

Reference the stable FinVas profile ID from memberships, staff assignments and audit events. Use the tenant-scoped customer ID for the borrower on loans and assignments. Enforce a unique provider/subject pair in `auth_identities`. Resolve the current profile from the verified Supabase user ID on the trusted side. Prevent client writes to identity mappings and avoid matching accounts by email alone. Preserve historical IDs when an authentication provider changes.

## 9. Security and privacy requirements

- Enable RLS on every client-accessible tenant/customer/financial table. Deny by default. Define operation-specific policies (read, insert, update, delete) and test cross-tenant access with actual authenticated identities.
- Derive tenant and actor identity from authenticated, active membership inside protected operations. Validate authorized loan/customer relationships, role, collection assignment and tenant status before writes.
- Expose only the Supabase URL and public publishable/anonymous key to the browser. Keep service-role/secret keys in protected server or Edge Function secrets; never ship them in the bundle, logs or source control.
- Restrict grants for sensitive RPC functions. Prefer invoker security where possible; if `SECURITY DEFINER` is essential, explicitly verify caller permissions, fix the search path, schema-qualify objects and restrict execute privileges.
- Protect routes and direct database/API access. Suspending a tenant or membership must prevent further tenant operations, regardless of cached UI role state.
- Use private buckets and authorized, short-lived access links for documents if added. Minimize personal data and avoid storing government identifiers, banking credentials or other sensitive documents without a verified need and approved controls.
- Record audit events for role/assignment changes, tenant status, product changes, approval, disbursement, collection, correction and financial export. Keep secrets and unnecessary customer details out of logs.
- Configure secure authentication, appropriate session controls, HTTPS and recovery procedures. Require stronger authentication for privileged accounts. Verify backup and restore procedures before production use; never claim the free plan provides guaranteed uptime or backups.
- Before using real customer data or lending operations, confirm the tenant's applicable Indian lending, privacy, disclosure, record-retention, and other regulatory requirements with qualified professionals. Do not implement live money transfers or enable unapproved charges without review.

## 10. Dashboards and reports

Provide role-scoped, timezone-aware metrics and drill-downs. Show calculation definitions and date filters.

- Platform: tenant status, tenant counts, and authorized aggregate operational metrics.
- Tenant: disbursed principal, outstanding principal, amount scheduled for today, amount collected today, overdue installments/amount, active loans, corrected/reversed collections, and daily/weekly/monthly/custom product breakdowns.
- Collection administrator: assigned customer collection queue, daily targets based on actual due amounts, paid/partial/pending/overdue views and own collection history.
- Customer detail for authorized staff: principal, scheduled and paid amounts, next due date and outstanding amount for the selected borrower.
- Reports: business-date range, customer, product, collector and loan status filters; CSV export initially, printable receipts. Enforce the same access controls on exports as on screens.

## 11. Project structure and implementation workflow

### Clean Architecture in one project

Start with one repository and one Vite application. Keep database migrations and trusted server functions outside the frontend source tree. Create folders when the first working feature needs them. Keep the frontend and backend in this project until separate deployment is requested.

```text
src/
  app/                  # routing, providers and dependency wiring
  features/
    auth/               # repeat this layout for customers, loans, collections, etc.
      domain/           # business types, values and pure rules
      application/      # use cases, input/output types and ports
      presentation/     # React pages, hooks and forms
  shared/domain/        # shared business values such as Money and BusinessDate
  components/ui/        # reusable UI primitives
  infrastructure/
    supabase/           # SDK client, generated types, adapters and row mappers
  i18n/                 # locale resources and configuration
supabase/
  migrations/
  functions/
tests/
  contracts/            # shared behavior expected of each adapter
  e2e/                  # browser journeys
```

### Dependency rules

1. Domain code uses plain TypeScript. Keep React, database rows, network calls, storage, JWTs and environment variables outside the domain. Share values and rules only when they have the same meaning across features.
2. Application use cases depend on domain types and small interfaces called ports. Define them around user actions such as `AuthPort.signIn`, `AccessPort.listWorkspaces` and `CollectionPort.recordPayment`. Specify arguments, results and errors. Avoid a generic CRUD repository for unrelated operations.
3. Presentation calls use cases. Keep routing, translations, form rendering and TanStack Query here or in the app shell. Access another feature through its public use cases or types. Reusable UI controls receive data and callbacks through props.
4. Infrastructure implements ports. Within the frontend, confine the Supabase SDK, token handling, raw rows, RPC names and generated types to `src/infrastructure/supabase/`. Convert them into FinVas types and stable errors at the boundary. Only the app's composition root (`src/app/create-app-services.ts`) selects concrete adapters and injects them into use cases.
5. Trusted backend code enforces the business rules on every write. Browser checks improve usability only. Preserve tenant, assignment and customer checks in RLS and protected functions. A financial command such as `recordPayment` must be one idempotent server transaction including allocations, receipt and ledger. An application use case must never coordinate these as separate browser writes.

### Naming conventions

| Item | Convention | Example |
|---|---|---|
| Folders and source files | kebab-case | `loan-products/`, `sign-in.ts`, `sign-in-page.tsx` |
| Types, components and interfaces | PascalCase, no interface prefix | `LoanProduct`, `SignInPage`, `AuthPort` |
| Concrete adapters | Provider + capability + Adapter | `SupabaseAuthAdapter` in `supabase-auth-adapter.ts` |
| Functions, fields and hooks | camelCase, verbs for actions | `recordPayment`, `tenantId`, `useSession` |
| Boolean values | Use a predicate | `isActive`, `canCollect`, `hasAccess` |
| Database | Plural snake_case tables, singular snake_case columns | `loan_products`, `tenant_id` |
| Tests | Match the subject with a test suffix | `sign-in.test.ts`, `auth.contract.test.ts`, `login.spec.ts` |

Keep the three role identifiers in section 3 unchanged. Use one term per business concept throughout code, contracts and tests. Distinguish the user who signs in from the customer who holds a loan. Keep generated filenames and framework-required names intact.

### Future separation and Oracle review

- Preserve the behavior of each use case independently of its implementation. Define contract examples with opaque string IDs, exact money as decimal strings with currency, calendar dates as `YYYY-MM-DD`, UTC instants with a timezone, stable error codes and idempotency keys for financial commands.
- When splitting projects, publish a versioned HTTP contract such as OpenAPI. Implement a frontend HTTP adapter and an independently deployable backend. Start with one read flow against PostgreSQL to verify the API boundary. Keep the browser independent of database drivers. Another frontend can use the same HTTP contract. A different backend language can implement the same behavior using the same contract fixtures.
- Above 70 users, review Oracle using measured concurrency, response times, workload, operating costs and maintenance needs. Track registered, active and simultaneous users separately until the intended threshold metric is confirmed. Treat migration as a decision after review.
- If Oracle is selected, keep the API stable. Implement persistence, transaction handling and authorization for the target backend. Explicitly replace PostgreSQL RLS, RPCs and Auth-specific lookups with equivalent trusted enforcement. Keep identity migration independent. Rehearse a data copy, reconcile tenant counts, balances, allocations, receipts and audit history, run the same access and concurrency tests and verify rollback before cutover.

### Implementation order

Implement in this order, keeping each phase independently testable:

1. Scaffold the app with strict TypeScript, Tailwind/shadcn, environment validation, responsive layouts, internationalization and routing. Establish dependency checks and exercise sign-in through a test adapter before connecting Supabase.
2. Establish Supabase migrations, tenant model, three roles, staff authentication and invitations, customer records, assignments and RLS. Test authorization before building financial writes.
3. Build global tenant administration, tenant staff/customer management and assignments.
4. Build versioned loan products and obtain agreement on calculation rules. Implement schedule preview/generation, approval and loan disbursement.
5. Build installment queues, collections, atomic allocations, receipts, audit history and reconciliation/corrections.
6. Build staff views of customer loan history, role-scoped dashboards and reports, and complete translations.
7. Run automated security, calculation and interaction tests; verify deployment, environment isolation, recovery and production readiness.

Do not create all modules as superficial placeholders. Finish and verify the current phase before moving on. Avoid copying proprietary UI designs; use a clear original FinVas interface.

## 12. Acceptance criteria and quality gates

- Enforce layer imports in lint or a dependency test. Run domain and use-case tests without a browser, network or Supabase credentials. Run the same sign-in and workspace contract tests against a test adapter and the development Supabase adapter. Changing adapter wiring must leave use cases and React screens unchanged.

- A global administrator can onboard two separate tenants and invite their owners. A tenant owner cannot obtain another tenant's data through modified URLs, direct SDK queries or RPC calls.
- Tenant owners can invite staff and create customer records. Collection admins can service only authorized customers. Verify that adding a customer creates no authentication identity, profile, invitation or membership. Matching customer contact details never grant access to the site or API.
- A tenant can configure daily, weekly, monthly and custom loan products with independent interest rates and versions. Regenerating a preview is deterministic and existing loan schedules remain unchanged after product edits.
- Due dates remain correct across holidays, month-end, leap years, timezone boundaries and custom intervals using the agreed policies.
- Collections support approved partial-payment and allocation behavior. Duplicate submissions, concurrent payments and unauthorized reversals do not corrupt balances or produce duplicate receipts.
- Disbursement, installment principal totals, allocations, receipt history, outstanding balances and financial entries reconcile using exact arithmetic.
- All six initial languages are selectable; key screens are responsive, accessible and show correct INR/date formatting.
- Test role-based UI and RLS independently; cover cross-tenant access, suspended users, forged tenant IDs, product validation, schedule edge cases, exact arithmetic, payment idempotency, and export scope.
- Before delivery, run lint, type checks, tests and production build; report failures and unresolved business rules honestly. Never mark incomplete or untested functionality as finished.

## 13. Business decisions to confirm before production

Ask the owner for a small set of concrete sample loans and expected schedules. Confirm the exact interest formula and rate period, rounding, first installment timing, permitted collection days, holiday adjustment, partial and early payment behavior, allocation order, overdue rules, correction approval and receipts. Confirm any applicable regulatory/contractual constraints, permissions, and data retention before production. Use explicit, clearly marked test assumptions only in development until those decisions are approved.

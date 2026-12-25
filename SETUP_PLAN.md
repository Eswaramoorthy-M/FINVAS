# FinVas setup plan

**First milestone** — The platform owner and authorized company staff sign in with email and password, reach the correct workspace, see only permitted records and can sign out. Demonstrate this with two fictional tenants and all three roles before building financial transactions. Customers are borrower records only.

The [FinVas guide](SKILL.md) defines the business rules. Follow its [architecture and naming conventions](SKILL.md#11-project-structure-and-implementation-workflow) from the first feature. Keep one project for now. This plan assumes email and password for the first release.

## Architecture of the first feature

React calls the `signIn` and `listWorkspaces` use cases. The use cases depend on interfaces that belong to FinVas. The app chooses the implementations at startup.

~~~text
SignInPage → signIn → AuthPort                  ← SupabaseAuthAdapter
Workspace picker → listWorkspaces → AccessPort  ← SupabaseAccessAdapter
~~~

The arrows show source code dependencies. Both adapters implement the application interfaces. A test can supply in-memory implementations. A future standalone API can supply HTTP implementations. Neither change should require edits to the pages or use cases.

| Contract | Expected behavior |
|---|---|
| `AuthPort.signIn({ email, password })` | Return a signed-in FinVas identity or a stable error such as `invalid_credentials`. Keep tokens private to the adapter. |
| `AccessPort.listWorkspaces()` | Resolve current authorized workspaces from the session. A platform owner has a platform workspace. Tenant workspaces require active access. |
| `AuthPort.signOut()` | End the session. The application clears private state and redirects to sign-in. |

Design future financial operations around complete business commands. For example, one payment request carries an idempotency key and returns a receipt reference. The trusted backend owns the transaction.

## 1. Prepare the frontend

- [ ] Initialize Git in the existing folder. Preserve `SKILL.md`, `.agents/` and this plan. Use a supported Node LTS release, npm and a lockfile. Scaffold Vite with React and strict TypeScript in place without overwriting existing files.
- [ ] Set up Tailwind CSS, shadcn/ui, React Router, TanStack Query, React Hook Form, Zod and i18next. Pin `@supabase/supabase-js`. Keep its single client inside `src/infrastructure/supabase/`.
- [ ] Put sign-in screens under `src/features/auth/presentation/`, use cases and ports under `application/` in that feature and pure business types under `domain/`. Wire adapters in `src/app/create-app-services.ts`. Keep reusable controls in `src/components/ui/` and locales in `src/i18n/`. Load protected route groups on demand.
- [ ] Enforce the import rules in lint, including relative paths and aliases. Forbid React and provider imports in domain and application code. Reject direct adapter imports in UI code. Include a failing import example in the boundary check's test suite.
- [ ] Track an empty `.env.example` with `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Ignore real local environment files. Validate configuration at startup and show a clear setup message if missing. Keep privileged credentials outside the browser and repository.
- [ ] Add lint, type checking, Vitest, React Testing Library, Playwright and a production build. Start with a working sign-in form and component tests while the cloud environment is prepared.

## 2. Design the first screens

Use Frontend Design for hierarchy, shadcn/ui for accessible controls and React Best Practices for routing and data fetching. The visual direction is provisional.

Proposed palette — ink `#142D3B`, teal `#00685F`, paper `#FFFFFF`, canvas `#F3F7F8`, overdue `#A63726`. Use Source Sans 3 with Noto Sans fallbacks for Indian scripts. Left-align labels and right-align amounts using tabular numerals. Pair status colors with text.

~~~text
Sign in on a phone               Collection workspace on desktop
FinVas          Language ▾       FinVas   Business ▾       Language ▾  Account
Sign in                          Today    Assigned customers       Search
Email      [             ]       List     Customer       Due date    Amount (₹)
Password   [        Show ]                ...            ...                ...
Forgot password?                          Selected customer details
[        Sign in         ]
~~~

Keep sign-in focused on staff credentials. Staff need the next assigned customer on a phone, so use a single ordered list there. Once loans exist, show the next payment and receipt history inside the authorized staff view of each customer. Show honest empty states until records exist.

- [ ] Add a language selector before and after login for English, Tamil, Hindi, Kannada, Telugu and Malayalam. Persist the signed-in preference with an English fallback. Verify long translations, keyboard focus and errors at 360 px and desktop widths.
- [ ] Format INR with Indian grouping. Use the tenant's business timezone, defaulting to Asia/Kolkata. Keep due dates as calendar dates.

## 3. Prepare Supabase Cloud and PostgreSQL

No connected project was clearly named FinVas during planning. Confirm the organization, region and cost before provisioning a dedicated `finvas-dev` project or identifying an existing development target. Keep production separate. Frontend work can start without the Supabase CLI.

- [ ] Inspect the selected project's existing tables and Auth settings. Use the Supabase and PostgreSQL skills to plan each change. Keep ordered SQL changes in `supabase/migrations/`, apply them to development through the Supabase connector and record the matching migration history. Check replay on an empty test database and generate `src/infrastructure/supabase/database.types.ts` from the verified schema.
- [ ] First migration — create `profiles` with independent FinVas IDs, restricted `auth_identities` mapping verified Supabase subjects to profiles, `tenants`, separate `platform_roles`, `tenant_memberships` and append-only `audit_logs`. Enforce active membership and tenant status. Limit profile edits to permitted fields. Test that changing email cannot change ownership.
- [ ] Second migration — add `customers` and `customer_assignments`. Keep borrower records independent of Auth. Use tenant-scoped composite foreign keys and uniqueness constraints to prevent cross-tenant assignments. Index membership, assignment and customer lookups.
- [ ] Include explicit grants and Row Level Security (RLS) in each migration. Deny access by default. Restrict reads and writes separately and validate the resulting rows on updates. Keep privileged role management server-side. Check security and performance advisors after applying changes. [Supabase RLS guide](https://supabase.com/docs/guides/database/postgres/row-level-security)

## 4. Connect email login and JWT sessions

1. Disable public registration. Provision the first platform owner through a controlled administrative procedure. Allow only the platform owner to invite tenant owners and only tenant owners to invite their own collection admins. Configure allowed invitation and password recovery redirects, then test staff email delivery. [Email setup](https://supabase.com/docs/guides/auth/auth-smtp)
2. Build `/login`, `/forgot-password`, `/reset-password` and invitation acceptance. Inside the Supabase adapter, use `signInWithPassword` and let Supabase Auth issue the JWT access token and refresh token. Let the SDK restore and refresh the session. Map SDK events to FinVas session states. Keep passwords and tokens out of application logs. [Password authentication](https://supabase.com/docs/guides/auth/passwords) and [session lifecycle](https://supabase.com/docs/guides/auth/sessions)
3. Resolve access from the authenticated user ID and active database records. Wait for this lookup before rendering private content. If multiple memberships are active, offer only those workspaces. Deny access when none are valid. Never accept roles from a login field, editable metadata or browser storage.
4. Scope cached data by identity and tenant. Clear private data on sign-out, account changes, workspace changes and failed session refresh. Enforce current permissions on every database request, including when a suspended user still holds an unexpired JWT.

| Role | Landing route | First useful view |
|---|---|---|
| Global Administrator | `/admin/tenants` | Tenant list and activation status |
| Tenant Super Administrator | `/admin/customers` | Own tenant's customers |
| Collection Administrator | `/admin/assigned` | Assigned customers only |

## 5. Verify the first milestone

- [ ] Run sign-in and workspace selection against in-memory test adapters without cloud credentials. Run the same contract suite against Supabase development accounts. Check valid sign-in, invalid credentials, missing membership and sign-out. Keep test adapters out of production wiring.
- [ ] Verify that sign-in and workspace pages need no edits when switching adapters. Run authorization tests against the real development database separately.
- [ ] With fictional data, test successful and failed login, recovery, invite acceptance, reload, token refresh, logout and browser back navigation.
- [ ] Use actual test identities and the publishable client to check both allowed and denied direct database queries. Cover two tenants, an unassigned customer, a non-staff identity with matching customer contact details, a suspended membership and a suspended tenant. Confirm protected URLs and cached data respect the same boundaries.
- [ ] Run lint, type checks, unit tests, browser tests, database policy tests and production build. Verify a Cloudflare Pages preview with development settings and deep links before release.

**Next milestone** — Add tenant onboarding, staff management and customer assignment workflows. Then confirm example loan schedules, interest, rounding and allocation rules before implementing disbursement, collections, receipts and reconciliation.

## 6. Later decisions

Keep the current project together. When separate projects are needed, introduce a versioned HTTP API and move the frontend behind that contract before changing the database. Review Oracle after usage exceeds 70 users. Document whether that count means registered, active or concurrent users. Follow the migration checks in section 11 of the project guide. No Oracle installation, extra server or repository split is part of this milestone.

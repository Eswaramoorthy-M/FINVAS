# FinVas authentication review

**Scope** covers local code and the FINVAS cloud development project. Database checks confirmed 20 RLS-enabled tables, no anonymous column grants, anonymous REST denial and an audited administrator-only company insert inside a rolled-back transaction. The Cloudflare deployment returned CSP, frame denial and noindex headers and redirected a signed-out protected route to login. Hosted browser sign-in, cross-tenant tests with hosted accounts and password recovery delivery still require verification.

## Hosted controls

**SEC-01 · Staff access.** Public signup and anonymous sign-in are disabled. Supabase confirmed sending the first invitation. Access requires a mapped Auth UUID and active profile. Only the platform administrator can create a company. Private commands also validate the tenant role and customer assignment before posting. The default Auth email templates return a short-lived session handled in an isolated, memory-only client. The default destination is https://finvas-dev.pages.dev. Both that origin and loopback port 5174 allow the exact invitation and recovery paths.

The security advisor flags disabled leaked-password protection, which the dashboard reserves for Pro and above. The minimum password length is 12. Review the protection and privileged-user MFA before production. The other security notices cover RLS with no browser policies on identity mappings, audit history and 12 private tables. Client roles have no direct grants on these tables. Authorized audit history is returned through the scoped workspace read.

## Medium priority

**SEC-02 · Browser session exposure.** The SDK uses [per-tab session storage](src/infrastructure/supabase/connection.ts#L20) to survive refreshes. Same-origin scripts can access it. Keep untrusted HTML and third-party scripts out of the app. The [Pages policy](public/_headers#L6) restricts scripts to the same origin. Verify the effective policy on a preview and scope the Supabase destination to each deployment's approved project. Consider a server-managed cookie session when a separate backend is introduced.

**SEC-03 · Session and permission changes.** [Sign-out](src/infrastructure/supabase/supabase-auth-adapter.ts#L44) requests local session revocation and clears local credentials even on network failure. Failed remote revocation can leave a previously issued token valid until expiry. [Session refresh](src/app/app.tsx#L49) and focus rechecks limit stale displays. The [customer policy](supabase/migrations/20261225050133_staff_workspaces.sql#L137) checks current access on each query. Financial commands recheck the actor and membership under a tenant lock. The database checks the expected balance and deduplicates matching request IDs.

## Verified locally

- Database client grants allow the caller's language preference and platform-only company creation. Identity mappings and audit history have no browser grants. The private helper functions resolve identity from the authenticated subject and set a fixed search path.
- PostgreSQL tests exercise anonymous access, suspended users and tenants, revoked assignments, unrelated customers and cross-tenant foreign keys. Browser tests cover direct route denial, switching workspaces, unsuccessful logout and refresh rejection with simulated HTTP responses.
- One-time link hashes are removed from browser URLs and verified by the SDK on submit. The app renders React text, avoids HTML injection and uses generic authentication messages.
- The dependency audit initially flagged the DOM testing stack. Updating jsdom resolved the reported findings. No known vulnerabilities were reported by the final npm audit. This does not establish production security.

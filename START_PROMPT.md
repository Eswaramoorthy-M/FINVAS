# FinVas kickoff prompt

Copy the text below into a new Codex chat in the FinanceProject folder.

```text
Start implementing FinVas in this workspace. Read SKILL.md, SETUP_PLAN.md
and PROJECT_PLAN.md first. Inspect existing files and preserve my work.
Follow the finvas-project skill and the naming and dependency rules in
section 11. Give me a short execution plan, then implement phases 1 and 2
of PROJECT_PLAN.md as one working authentication milestone.

Use frontend-design, shadcn and vercel-react-best-practices for the UI.
Build one React + Vite + strict TypeScript app with Tailwind, shadcn/ui,
React Router, TanStack Query, React Hook Form, Zod and i18next. Use npm.
Support English, Tamil, Hindi, Kannada, Telugu and Malayalam. Design for
phones and desktops. Include accessible validation and loading, empty,
error and access-denied states.

Keep domain rules and use cases independent of React and Supabase.
Define AuthPort and AccessPort, test with in-memory adapters, then wire
Supabase adapters in the composition root. Isolate generated types, SDK
calls and tokens in infrastructure. Enforce boundaries with automated
checks. Keep one project now. Preserve the option to introduce an HTTP
backend and review Oracle after 70 users. Do not split projects now.

Use the Supabase and PostgreSQL skills for the hosted development database.
Implement staff-only email and password login, JWT session refresh,
password recovery, sign-out and active workspace selection. Use stable
FinVas user IDs, migrations, explicit grants and Row Level Security.
Provide a useful landing view for platform_owner, tenant_owner and
collection_admin. Disable public signup and restrict invitations to
company personnel. Enforce access on the trusted backend.

Customers are tenant-owned borrower records only. Staff manage customer
details, loans, payments and receipts. Do not build customer sign-in,
invitations, account linking, self-service pages or public receipt links.
Test that a customer record alone grants no site or API access.

Use two fictional tenants and test all three roles. Never expose privileged
keys or include a test login in production. If the cloud target is unclear,
finish the local implementation and tests, then identify the exact input
needed. Do not modify an unrelated database, provision paid resources,
send real invitations or deploy publicly without my authorization.

Run lint, type checks, architecture checks, unit and adapter contract tests,
Playwright mobile and desktop journeys, applicable RLS tests and a production
build. Use security-best-practices for a focused authentication review.
Distinguish simulated tests from checks against a real development database.
Fix failures where possible. Update the roadmap with verified results.

Stop after this milestone. Give me the local run commands, changed files,
test results, any blocked checks and the next step. Leave loan calculations,
payments and later modules for their planned phases.
```

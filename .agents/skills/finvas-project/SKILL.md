---
name: finvas-project
description: Apply FinVas Clean Architecture, naming and backend portability rules when planning, designing, implementing or testing the staff workspace, tenant access, customer records, configurable vatti loans, collections, Irrupu, expenses, cash handovers and reports.
---

# FinVas

Use the [project guide](../../../SKILL.md) at the workspace root as the source of truth. Read the relevant sections before making changes. Keep shared requirements in that file.

- For interface work, use sections 2–5 and 10. Identify the role and task first. Check a narrow phone screen, keyboard navigation, translated labels, Indian currency grouping and payment confirmation states where applicable.
- For loan calculations, collections and receipts, use sections 6–7 and 13. Identify unresolved business decisions before implementing a formula.
- For Irrupu (இருப்பு), apply sections 6–10 and 13. Reconcile physical cash separately from UPI and bank transfers, reserve pending handovers, require tenant-owner confirmation, and enforce available company cash on net cash disbursements. Check [the product workflows](../../../docs/configurable-vatti-products.md) for noncash renewals and upfront deductions.
- For data access, apply sections 3, 8 and 9. Only the platform owner and company staff sign in. Keep customer records separate from accounts and check tenant and collector assignment boundaries.
- For setup, implementation and refactoring, read sections 11–12 for naming, dependency boundaries, adapter contracts and acceptance tests. Keep business rules independent of React and Supabase. Use the [setup plan](../../../SETUP_PLAN.md) for the first milestone.

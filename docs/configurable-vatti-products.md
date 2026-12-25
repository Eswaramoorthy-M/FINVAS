# Configurable vatti products

Development and fictional records only. A Tenant Super Administrator can create several loan products for one company. Each product version owns its rules. The global administrator sees company totals. Collection Administrators work with assigned loans and cannot edit terms.

## Try a product

1. In the local demo select **Tenant Super Administrator → Loan products → New product**. Choose the term, calendar and collection rules. Save the product.
2. Choose **New loan** on its card. Select a customer, enter the principal and check the first eligible date. Review the schedule, deductions, net disbursement and total repayable. Save, approve and record the simulated disbursement.
3. Open **Collections** as the owner or assigned collector. Filter by frequency and area. Choose **Collect** to review the principal, interest, any change to future interest, and the resulting balance. For a missed visit, use **Not paid**, enter a reason and optionally schedule a follow-up.
4. Check the receipt, loan history and reports. Edit the product and compare an existing loan with a new draft. The old agreement retains the original version.

### Fictional acceptance examples

| Product | Configuration | Expected result |
| --- | --- | --- |
| Daily | ₹10,000, 100 installments, 10% full term, deduct upfront, skip Sundays and Jan 3, 2028 | ₹9,000 net disbursement. Collect ₹100 principal each time. After Jan 1, the next due date is Jan 4. |
| Weekly | ₹20,000, 20 installments, 10% full term, Monday, no advances | ₹1,100 each Monday. No ordinary payment before the first due date. |
| Monthly | ₹10,000, three cycles, flexible principal, reducing balance, 2% per month, first due today | ₹200 of interest today leaves the principal at ₹10,000. A further ₹5,000 of principal today reduces each of the next two interest amounts to ₹100. |
| Renewal | Old loan has ₹10,000 principal and ₹200 due interest, future interest waived on settlement. New loan is ₹20,000 with ₹400 upfront interest. | Deduct ₹10,200 for the old agreement and ₹400 upfront. Disburse ₹9,400. The ₹10,200 is a noncash settlement and is excluded from collection totals. |

## Product decisions

| Choice | Effect |
| --- | --- |
| Repayment | Divide principal across installments, collect interest with principal due at maturity, or allow flexible principal before maturity. Flexible principal requires partial payments. With interest-only schedules, turn off advances to keep principal due at maturity. |
| Interest | A flat rate applies once to the full term or to the original principal each cycle. A reducing rate applies per cycle to scheduled opening principal. Early principal payments may lower future interest. Due interest stays fixed and missed payments never add interest. |
| Rounding | Round half up to paise or whole rupees on the full-term interest or each periodic charge. Principal and full-term interest remainders go to the final installment. All amounts use integer paise, rates use basis points. |
| Upfront interest | Available on flat installment products. Subtract the full charge once and collect principal only. The net amount disbursed must remain positive after all deductions. |
| Calendar | Set the default first offset in days. The owner can override the first eligible date on a loan. Configure a weekly weekday, monthly date or month end. Short months use their final day and then return to the original anchor. Custom intervals use days. Excluded weekdays and listed holidays move a due date forward. Daily and custom intervals start again from the adjusted date. |
| Missed visits | Keep unpaid installments due or allow an explicit one-cycle extension at a missed visit, once per loan per business day. An extension moves the unpaid schedule forward and adds no fee. Grace days delay overdue classification without hiding amounts due. |
| Allocation | Oldest installment first. Choose principal or interest priority within the installment. Partial payments and permission to manually choose the split are separate controls. With both enabled, staff can select principal, interest or both within the eligible balances. |
| Advances and closure | Allow or block advance installments. Future reducing interest cannot be prepaid. Flexible principal may be paid early even with advances off. The owner can disable early settlement, require the full balance or waive uncollected future interest. Upfront interest cannot be waived. |
| Renewal | The previous agreement controls eligibility. Disable renewal, keep both loans open or deduct the old agreement's settlement. Deduction requires settlement permission. The new loan uses an active configurable product for the same customer. The database rechecks the payoff at issue. |

## Implementation and rollout plan

1. **Domain and product setup** — [Policy and schedule](../src/features/workspace/domain/vatti.ts) define the calculation and validation used in local review. [Product form](../src/features/workspace/presentation/product-form.tsx) creates a version on edit. Older flat-term contracts keep their existing workflow.
2. **Transactions and reports** — [Workspace port](../src/features/workspace/application/workspace-port.ts) isolates the UI from Supabase. [Migration](../supabase/migrations/20261225104758_configurable_vatti_products.sql) validates policy, computes schedules, checks the tenant, assignment, loan revision and expected balance, and commits financial records in one transaction. The original installment schedule and pre-payment snapshots support auditing. Reports separate renewal offsets and upfront deductions from cash collections.
3. **Local verification** — Run `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:e2e`, `npm run test:demo` and `npm run build -- --mode supabase`. The automated database tests use disposable PostgreSQL with fictional records.
4. **Hosted development, pending** — Back up and rehearse on a separate development database. Apply the migration before publishing the matching frontend. Verify two companies, reassignments, stale requests, reversals and legacy agreements against authenticated sessions. Keep the release and hosted data unchanged until rollout. A rollback after new loans exist must preserve all posted records. Do not drop the new columns or replay the earlier migrations.
5. **Before real use** — Confirm sample schedules and receipts with each business, review local-language terms, obtain approval for the financial rules and complete operational and compliance review. Use [Irrupu](../README.md#irrupu-இருப்பு) to reconcile collections, expenses, confirmed physical handovers and subsequent cash disbursements.

New configurable loans accept payments on the tenant business date only. Overpayments are rejected. A pending correction blocks further payments. Reverse the most recent payment first with tenant-owner approval. A renewal offset cannot be reversed as an ordinary payment. There is no compounding, proration, automatic conversion of monthly rates to daily rates, late fee, penalty, or money transfer. The development lending switch remains required.

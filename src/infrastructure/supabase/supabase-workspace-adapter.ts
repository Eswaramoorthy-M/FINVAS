import { z } from 'zod'
import type { Client } from './connection'
import type {
  WorkspacePort,
  LoanInput,
  Command,
  Result,
  InvitationIssue,
} from '@/features/workspace/application/workspace-port'
import { ROLES } from '@/features/auth/domain/access'
import { categories } from '@/features/workspace/domain/irrupu'
import { frequencies, methods } from '@/features/workspace/domain/book'
import type { Json } from './database.types'

const s = z.string(),
  n = z.int(),
  bool = z.boolean()
const policy = z.object({
  rounding: z.enum(['paise', 'rupee']),
  repayment: z.enum(['installments', 'interest_only', 'flexible']),
  ratePeriod: z.enum(['term', 'cycle']),
  basis: z.enum(['flat', 'reducing']),
  upfront: bool,
  allocation: z.enum(['principal', 'interest']),
  manualSplit: bool,
  partial: bool,
  advance: bool,
  settlement: z.enum(['disabled', 'full', 'due_only']),
  renewal: z.enum(['disabled', 'separate', 'offset']),
  missed: z.enum(['carry', 'extend']),
  grace: n,
  offset: n,
  weekday: n,
  monthDay: n,
  excluded: z.array(n),
  holidays: z.array(s),
  minimum: n,
  maximum: n,
})
const product = z.object({
  policy: policy.optional(),
  id: s,
  name: s,
  frequency: z.enum(frequencies),
  interval: n,
  count: n,
  rate: n,
  version: n,
  active: bool,
})
const installment = z.object({
  date: s,
  base: n,
  fee: n,
  paidBase: n.optional(),
  paidFee: n.optional(),
})
const preview = z.object({
  interest: n,
  upfront: n.optional(),
  payoff: n.optional(),
  rows: z.array(installment.extend({ number: n, amount: n })),
})
const cashRecord = z.object({
  id: s,
  agent: s,
  staffName: s.optional(),
  date: s,
  amount: n,
  reference: s,
  reason: s.optional(),
})
const workspace = z.object({
  availableCash: n.optional(),
  intake: z
    .array(z.object({ agent: s, date: s, method: z.enum(methods), collected: n, reversed: n }))
    .optional(),
  expenses: z
    .array(
      cashRecord.extend({
        category: z.enum(categories),
        method: z.enum(methods),
        note: s,
        reversedOn: s.optional(),
      }),
    )
    .default([]),
  movements: z
    .array(
      cashRecord.extend({
        kind: z.enum(['Opening', 'Deposit', 'Handover']),
        status: z.enum(['Posted', 'Pending', 'Accepted', 'Declined', 'Reversed']),
        reviewedOn: s.optional(),
      }),
    )
    .default([]),
  role: z.enum(ROLES),
  day: s,
  agent: s,
  development: bool,
  settings: z.object({ platform: s, branch: s, phone: s, receipt: s }),
  companies: z.array(
    z.object({
      id: s,
      name: s,
      city: s,
      owner: s,
      email: s,
      active: bool,
      invited: bool,
      customers: n,
      loans: n,
      outstanding: n,
      collected: n,
    }),
  ),
  staff: z.array(z.object({ id: s, name: s, email: s, active: bool, invited: bool })),
  customers: z.array(z.object({ id: s, name: s, phone: s, email: s, area: s, agent: s })),
  products: z.array(product),
  loans: z.array(
    z.object({
      id: s,
      customer: s,
      principal: n,
      first: s,
      terms: product,
      stage: z.enum(['Draft', 'Approved', 'Active', 'Cancelled']),
      received: n,
      revision: n.optional(),
      upfront: n.optional(),
      payoff: n.optional(),
      previous: s.optional(),
      visits: z
        .array(z.object({ date: s, reason: s, extended: bool, followUp: s.optional() }))
        .optional(),
      installments: z.array(installment).optional(),
      issued: s.optional(),
      method: s.optional(),
      ref: s.optional(),
    }),
  ),
  payments: z.array(
    z.object({
      id: s,
      loan: s,
      agent: s,
      amount: n,
      date: s,
      method: s,
      reference: s,
      note: s,
      balance: n,
      principalPaid: n.optional(),
      interestPaid: n.optional(),
      mode: z.enum(['auto', 'principal', 'interest', 'both', 'settle']).optional(),
      status: z.enum(['Posted', 'Requested', 'Declined', 'Reversed']),
      reason: s.optional(),
      reversedOn: s.optional(),
      collectorName: s.optional(),
    }),
  ),
  events: z.array(z.object({ actor: s, platform: bool, action: s, detail: s, at: s })),
})
const outcome = z.object({ id: s.optional(), invitation: z.uuid().optional() })
const invitationFailure = z.object({
  reason: z.enum(['rate_limited', 'restricted', 'invalid_email', 'provider']),
})
async function invitationIssue(response?: Response): Promise<InvitationIssue> {
  if (!response) return 'network'
  if (response.status === 429) return 'rate_limited'
  if (response.status === 401) return 'session'
  if (response.status === 403) return 'denied'
  const failure = invitationFailure.safeParse(await response.json().catch(() => null))
  return failure.success ? failure.data.reason : 'unknown'
}
const safeMessages = [
  'Email already in use',
  'Development lending disabled',
  'Please wait before resending',
  'Access denied',
  'Check amount and date',
  'Invalid transition',
  'Inactive collector',
  'Check correction',
  'Check product rules',
  'Insufficient cash in hand',
  'Insufficient company cash',
  'Check expense details',
  'Opening cash already recorded',
  'Complete the required fields',
  'Deduction must be less than principal',
  'No installment due',
  'Reverse later activity first',
  'Review the pending correction first',
  'Payment does not match product rules',
]
export class SupabaseWorkspaceAdapter implements WorkspacePort {
  constructor(private db: Client) {}
  async read(tenant: string | null) {
    const { data, error } = await this.db.rpc('workspace_read', { t: tenant! })
    if (error) throw new Error('Access denied')
    return workspace.parse(data)
  }
  private async command(
    tenant: string | null,
    op: string,
    body: Record<string, Json | undefined>,
    request: string,
  ) {
    const { data, error } = await this.db.rpc('workspace_command', {
      t: tenant!,
      op,
      b: {
        ...body,
        rules: [
          'expense',
          'cash_entry',
          'reverse_expense',
          'accept_cash',
          'decline_cash',
          'reverse_cash',
        ].includes(op)
          ? 'development-irrupu-v1'
          : body.policy || body.revision !== undefined || op === 'visit'
            ? 'development-vatti-v2'
            : 'development-flat-v1',
      },
      request,
    })
    if (error)
      throw new Error(
        safeMessages.includes(error.message)
          ? error.message
          : 'Could not save. Refresh and check the record.',
      )
    return data
  }
  async preview(tenant: string, input: LoanInput) {
    return preview.parse(await this.command(tenant, 'preview', input, crypto.randomUUID()))
  }
  async execute(tenant: string | null, { op, ...body }: Command, request: string): Promise<Result> {
    const { id, invitation } = outcome.parse(await this.command(tenant, op, body, request))
    if (!invitation) return { id }
    // The record is already committed. A mail failure must never replay the insert.
    try {
      const { data, error, response } = await this.db.functions.invoke('invite-staff', {
        body: { ticket: invitation },
      })
      if (!error && (data?.delivery === 'sent' || data?.delivery === 'existing'))
        return { id, delivery: data.delivery }
      if (error) return { id, delivery: 'pending', issue: await invitationIssue(response) }
    } catch {
      /* The administrator can retry delivery from the pending invitation. */
    }
    return { id, delivery: 'pending', issue: 'unknown' }
  }
}

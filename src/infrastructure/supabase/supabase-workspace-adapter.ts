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
import { frequencies } from '@/features/workspace/domain/book'
import type { Json } from './database.types'

const s = z.string(),
  n = z.int(),
  bool = z.boolean()
const product = z.object({
  id: s,
  name: s,
  frequency: z.enum(frequencies),
  interval: n,
  count: n,
  rate: n,
  version: n,
  active: bool,
})
const installment = z.object({ date: s, base: n, fee: n })
const preview = z.object({
  interest: n,
  rows: z.array(installment.extend({ number: n, amount: n })),
})
const workspace = z.object({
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
      b: { ...body, rules: 'development-flat-v1' },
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

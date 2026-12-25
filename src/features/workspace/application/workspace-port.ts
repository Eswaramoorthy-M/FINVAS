import type { Book, Product, Borrower } from '../domain/book'
import type { Role } from '@/features/auth/domain/access'

export type WorkspaceData = Book & { role: Role; day: string; agent: string; development: boolean }
export type LoanInput = {
  product: string
  version: number
  principal: number
  first: string
  previous?: string
  customer?: string
  payoff?: number
}
export type Preview = {
  upfront?: number
  payoff?: number
  interest: number
  rows: { date: string; number: number; base: number; fee: number; amount: number }[]
}
import type { ExpenseInput, CashInput, CashReview } from '../domain/irrupu'
export type Command =
  | ({ op: 'expense' } & ExpenseInput)
  | ({ op: 'cash_entry' } & CashInput)
  | { op: CashReview; id: string; reason: string; date: string }
  | { op: 'company'; id?: string; name: string; city: string; owner?: string; email?: string }
  | { op: 'company_status' | 'staff_status'; id: string; active: boolean }
  | { op: 'owner'; id: string; owner: string; email: string }
  | { op: 'staff'; id?: string; name: string; email: string }
  | { op: 'assign'; id: string; customers: string[] }
  | ({ op: 'customer'; id?: string } & Omit<Borrower, 'id'>)
  | { op: 'settings'; platform: string }
  | { op: 'settings'; branch: string; receipt: string; phone: string }
  | ({ op: 'product'; id?: string } & Omit<Product, 'id'>)
  | ({ op: 'draft'; customer: string } & LoanInput)
  | { op: 'approve' | 'cancel' | 'reverse' | 'decline'; id: string }
  | { op: 'issue'; id: string; method: string; reference: string }
  | {
      op: 'collect'
      id: string
      amount: number
      expected: number
      mode?: string
      principal?: number
      revision?: number
      date: string
      method: string
      reference: string
      note: string
    }
  | { op: 'request'; id: string; reason: string }
  | {
      op: 'visit'
      id: string
      reason: string
      followUp?: string
      extend: boolean
      revision: number
    }
  | { op: 'export' }

export type InvitationIssue =
  | 'rate_limited'
  | 'restricted'
  | 'invalid_email'
  | 'provider'
  | 'session'
  | 'denied'
  | 'network'
  | 'unknown'
export type Result = { id?: string } & (
  { delivery?: 'sent' | 'existing' } | { delivery: 'pending'; issue: InvitationIssue }
)
export interface WorkspacePort {
  read(tenant: string | null): Promise<WorkspaceData>
  execute(tenant: string | null, command: Command, request: string): Promise<Result>
  preview(tenant: string, input: LoanInput): Promise<Preview>
}

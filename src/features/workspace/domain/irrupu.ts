import { methods, sum, OWNER, netCash } from './book'
import type { Payment, Book } from './book'

export type PaymentMethod = (typeof methods)[number]
export const categories = ['Fuel', 'Travel', 'Meals', 'Parking', 'Other'] as const
export type ExpenseInput = {
  amount: number
  method: PaymentMethod
  category: (typeof categories)[number]
  note: string
  reference: string
  date: string
}
export type Expense = ExpenseInput & {
  staffName?: string
  id: string
  agent: string
  reversedOn?: string
  reason?: string
}
// Aggregates can include a collector's own earlier receipts after reassignment.
// They carry no borrower, loan or receipt identifiers.
export type Intake = {
  agent: string
  date: string
  method: PaymentMethod
  collected: number
  reversed: number
}

export function checkExpense(input: ExpenseInput, day: string) {
  if (
    input.date !== day ||
    !Number.isSafeInteger(input.amount) ||
    input.amount < 1 ||
    input.amount > 99999999900 ||
    !methods.includes(input.method) ||
    !categories.includes(input.category) ||
    !input.note.trim() ||
    input.note.length > 100 ||
    input.reference.length > 100 ||
    (input.method !== 'Cash' && !input.reference.trim())
  )
    throw new Error('Check expense details')
}
export function receiptIntake(payments: Payment[]): Intake[] {
  const result: Intake[] = []
  for (const payment of payments) {
    const method = methods.find((m) => m === payment.method)
    if (!method) continue
    const { agent, date, amount, reversedOn } = payment
    result.push({ agent, date, method, collected: amount, reversed: 0 })
    if (reversedOn) result.push({ agent, date: reversedOn, method, collected: 0, reversed: amount })
  }
  return result
}

export function irrupu(
  intake: Intake[],
  expenses: Expense[],
  start: string,
  end: string,
  who: string,
) {
  const inRange = (date?: string) => !!date && start <= date && date <= end
  const selected = (row: { agent: string }) => who === 'All' || row.agent === who
  const receipts = intake.filter((e) => selected(e) && inRange(e.date))
  const entries = expenses.filter((e) => selected(e) && (inRange(e.date) || inRange(e.reversedOn)))
  const channels = methods.map((method) => {
    const payments = receipts.filter((p) => p.method === method)
    const collected = sum(payments, (p) => p.collected)
    const reversed = sum(payments, (p) => p.reversed)
    const spent = sum(
      entries.filter((e) => e.method === method),
      (e) => (inRange(e.date) ? e.amount : 0) - (inRange(e.reversedOn) ? e.amount : 0),
    )
    return { method, collected, reversed, spent, net: collected - reversed - spent }
  })
  return {
    entries,
    channels,
    collected: sum(channels, (c) => c.collected),
    reversed: sum(channels, (c) => c.reversed),
    spent: sum(channels, (c) => c.spent),
    net: sum(channels, (c) => c.net),
  }
}

export type CashInput = {
  kind: 'Opening' | 'Deposit' | 'Handover'
  amount: number
  date: string
  reference: string
}
export type CashMovement = CashInput & {
  id: string
  agent: string
  staffName?: string
  status: 'Posted' | 'Pending' | 'Accepted' | 'Declined' | 'Reversed'
  reviewedOn?: string
  reason?: string
}
export type CashReview = 'accept_cash' | 'decline_cash' | 'reverse_cash' | 'reverse_expense'

export function cashBalance(book: Book, who: string) {
  const company = who === OWNER
  const payments = book.intake ?? receiptIntake(book.payments)
  const received = sum(payments, (p) =>
    p.agent === who && p.method === 'Cash' ? p.collected - p.reversed : 0,
  )
  const spent = sum(book.expenses, (e) =>
    e.agent === who && e.method === 'Cash' && !e.reversedOn ? e.amount : 0,
  )
  const moved = sum(book.movements, (m) => {
    if (company) return m.status === 'Posted' || m.status === 'Accepted' ? m.amount : 0
    return m.agent === who && (m.status === 'Accepted' || m.status === 'Pending') ? -m.amount : 0
  })
  const issued = company
    ? sum(book.loans, (l) => (l.issued && l.method === 'Cash' ? netCash(l) : 0))
    : 0
  return received - spent + moved - issued
}
export function requireCash(available: number, amount: number, company: boolean) {
  if (amount > available)
    throw new Error(company ? 'Insufficient company cash' : 'Insufficient cash in hand')
}

// Explain the change in the company till for a period including later reversals.
export function companyRotation(book: Book, start: string, end: string) {
  const inside = (day?: string) => !!day && day >= start && day <= end
  const transfers = sum(book.movements, (m) =>
    m.status === 'Accepted' && inside(m.reviewedOn) ? m.amount : 0,
  )
  const deposits = sum(book.movements, (m) =>
    m.kind === 'Handover'
      ? 0
      : (inside(m.date) ? m.amount : 0) -
        (m.status === 'Reversed' && inside(m.reviewedOn) ? m.amount : 0),
  )
  const disbursed = sum(book.loans, (l) =>
    inside(l.issued) && l.method === 'Cash' ? netCash(l) : 0,
  )
  const owner = irrupu(
    book.intake ?? receiptIntake(book.payments),
    book.expenses,
    start,
    end,
    OWNER,
  )
  const direct = owner.channels.find((c) => c.method === 'Cash')!.net
  return {
    transfers,
    deposits,
    direct,
    disbursed,
    change: transfers + deposits + direct - disbursed,
  }
}

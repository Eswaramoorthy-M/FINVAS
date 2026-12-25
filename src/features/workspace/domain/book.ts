import type { Expense, Intake, CashMovement } from './irrupu'
import type { Due, Policy, PayMode } from './vatti'
export type Visit = { date: string; reason: string; followUp?: string; extended: boolean }
export type Company = {
  id: string
  name: string
  city: string
  owner: string
  email: string
  active: boolean
  invited: boolean
  customers: number
  loans: number
  outstanding: number
  collected: number
}
export type Staff = { id: string; name: string; email: string; active: boolean; invited: boolean }
export type Borrower = {
  id: string
  name: string
  phone: string
  email: string
  area: string
  agent: string
}
export const frequencies = ['Daily', 'Weekly', 'Monthly', 'Custom'] as const
export type Frequency = (typeof frequencies)[number]
export type Product = {
  id: string
  name: string
  policy?: Policy
  frequency: Frequency
  interval: number
  count: number
  rate: number
  version: number
  active: boolean
}
export const methods = ['Cash', 'UPI', 'Bank transfer'] as const
export type Loan = {
  received?: number
  installments?: Due[]
  revision?: number
  upfront?: number
  previous?: string
  payoff?: number
  visits?: Visit[]
  id: string
  customer: string
  principal: number
  terms: Product
  first: string
  stage: 'Draft' | 'Approved' | 'Active' | 'Cancelled'
  issued?: string
  method?: string
  ref?: string
}
export type Payment = {
  collectorName?: string
  principalPaid?: number
  interestPaid?: number
  mode?: PayMode
  previousPlan?: Due[]
  postedRevision?: number
  id: string
  loan: string
  agent: string
  amount: number
  date: string
  method: string
  reference: string
  note: string
  balance: number
  status: 'Posted' | 'Requested' | 'Reversed' | 'Declined'
  reason?: string
  reversedOn?: string
}
export type EventRow = {
  actor: string
  platform: boolean
  action: string
  detail: string
  at: string
}
export type Book = {
  companies: Company[]
  staff: Staff[]
  customers: Borrower[]
  products: Product[]
  loans: Loan[]
  movements: CashMovement[]
  availableCash?: number
  expenses: Expense[]
  intake?: Intake[]
  payments: Payment[]
  events: EventRow[]
  settings: { platform: string; branch: string; phone: string; receipt: string }
}
export const HOME = 'KV'
export const COLLECTOR = 'ST-01'
export const OWNER = 'owner'

export function today(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}
export function advance(start: string, days: number, months = 0) {
  const date = new Date(start + 'T00:00:00Z')
  if (months) {
    const day = date.getUTCDate()
    date.setUTCMonth(date.getUTCMonth() + months + 1, 0)
    date.setUTCDate(Math.min(day, date.getUTCDate()))
  }
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}
export function dateAt(first: string, product: Product, index: number) {
  return product.frequency === 'Monthly'
    ? advance(first, 0, index)
    : advance(first, index * product.interval)
}
export function toPaise(value: string) {
  if (!/^\d{1,9}(\.\d{0,2})?$/.test(value)) return 0
  const [integer, decimal = ''] = value.split('.')
  return Number(integer) * 100 + Number(decimal.padEnd(2, '0'))
}
export const fromPaise = (n: number) =>
  (n < 0 ? '-' : '') +
  Math.floor(Math.abs(n) / 100) +
  '.' +
  String(Math.abs(n) % 100).padStart(2, '0')
export const sum = <T>(list: T[], amount: (v: T) => number) =>
  list.reduce((total, v) => total + amount(v), 0)
// Illustrative flat rate per term in basis points. Round once, half up to a paise.
export function netCash(l: Loan) {
  return l.principal - (l.upfront ?? 0) - (l.payoff ?? 0)
}
export function interest(loan: Loan) {
  if (loan.installments) return sum(loan.installments, (r) => r.fee)
  return Number((BigInt(loan.principal) * BigInt(loan.terms.rate) + 5000n) / 10000n)
}
export function paid(book: Book, id: string) {
  return sum(book.payments, (p) => (p.loan === id && p.status !== 'Reversed' ? p.amount : 0))
}
export function schedule(loan: Loan, received: number, day: string) {
  const { terms, principal } = loan
  const charge = interest(loan)
  const split = (value: number, i: number) =>
    Math.floor(value / terms.count) + (i === terms.count - 1 ? value % terms.count : 0)
  return Array.from({ length: terms.count }, (_, i) => {
    const agreed = loan.installments?.[i]
    const date = agreed?.date ?? dateAt(loan.first, terms, i)
    const base = agreed?.base ?? split(principal, i),
      fee = agreed?.fee ?? split(charge, i),
      amount = base + fee
    const paidBase = agreed?.paidBase ?? Math.min(received, base)
    const paidFee = agreed?.paidFee ?? Math.min(Math.max(0, received - base), fee)
    const applied = paidBase + paidFee
    received -= applied
    const remaining = amount - applied
    const state = !remaining
      ? 'Paid'
      : (terms.policy?.grace ? advance(date, terms.policy.grace) : date) < day
        ? 'Overdue'
        : applied
          ? 'Partial'
          : date === day
            ? 'Due today'
            : date < day
              ? 'Grace period'
              : 'Upcoming'
    return { number: i + 1, date, base, fee, paidBase, paidFee, amount, applied, remaining, state }
  })
}
export function position(book: Book, loan: Loan, day: string) {
  const received = loan.received ?? paid(book, loan.id)
  const rows = schedule(loan, received, day)
  const due = loan.stage === 'Active' ? sum(rows, (r) => (r.date <= day ? r.remaining : 0)) : 0
  const overdue =
    loan.stage === 'Active' ? sum(rows, (r) => (r.state === 'Overdue' ? r.remaining : 0)) : 0
  const principalLeft = sum(rows, (r) => r.base - r.paidBase)
  const interestLeft = sum(rows, (r) => r.fee - r.paidFee)
  const balance = principalLeft + interestLeft
  const status =
    loan.stage !== 'Active' ? loan.stage : !balance ? 'Closed' : overdue ? 'Overdue' : 'Active'
  return {
    loan,
    received,
    principalLeft,
    interestLeft,
    balance,
    due,
    overdue,
    status,
    rows,
    next: rows.find((r) => r.remaining > 0),
    borrower: book.customers.find((c) => c.id === loan.customer)!,
  }
}
export type Position = ReturnType<typeof position>
export const serial = (prefix: string, number: number) =>
  prefix + '-' + String(number).padStart(4, '0')

import { allocate, dueDate, remaining, settlement } from '../domain/vatti'
import type { Split } from '../domain/vatti'
import { advance, position, COLLECTOR, HOME, OWNER } from '../domain/book'
import type { Book, Loan, Payment } from '../domain/book'
import { ROLES } from '@/features/auth/domain/access'
import type { Role } from '@/features/auth/domain/access'

export interface DemoStore {
  read(): Book
  write(data: Book): void
  reset(): Book
}
export function visibleBook(book: Book, role: Role): Book {
  const primary = book.companies.find((c) => c.id === HOME)!
  const isGlobal = role === ROLES.platform,
    isCollector = role === ROLES.collector
  const companies = book.companies.filter((c) => isGlobal || c.id === HOME)
  const customers = book.customers.filter(
    (c) => !isGlobal && (!isCollector || c.agent === COLLECTOR),
  )
  const loans = book.loans.filter(
    (l) => customers.some((c) => c.id === l.customer) && (!isCollector || l.stage === 'Active'),
  )
  return {
    ...book,
    companies: companies.map((c) => (c.id === HOME ? { ...primary } : c)),
    customers,
    loans,
    payments: book.payments.filter((p) => loans.some((l) => l.id === p.loan)),
    staff: book.staff.filter((s) => !isGlobal && (!isCollector || s.id === COLLECTOR)),
    products: role === ROLES.owner ? book.products : [],
    events: book.events.filter((e) => isGlobal || (!isCollector && !e.platform)),
  }
}
export function canEnter(book: Book, role: Role) {
  return (
    role === ROLES.platform ||
    !!(
      book.companies.find((c) => c.id === HOME)?.active &&
      (role !== ROLES.collector || book.staff.find((s) => s.id === COLLECTOR)?.active)
    )
  )
}
export function postPayment(
  book: Book,
  loan: Loan,
  role: Role,
  input: Pick<Payment, 'amount' | 'date' | 'method' | 'reference' | 'note'>,
  day: string,
  split: Split = { mode: 'auto' },
) {
  const scoped = visibleBook(book, role)
  if (!canEnter(book, role) || !scoped.loans.includes(loan) || loan.stage !== 'Active')
    throw new Error('Access denied')
  const balance = position(book, loan, day).balance
  const config = loan.terms.policy
  if (config && book.payments.some((p) => p.loan === loan.id && p.status === 'Requested'))
    throw new Error('Review the pending correction first')
  if (config && input.date !== day) throw new Error('Check amount and date')
  const result = config
    ? allocate(loan.installments!, loan.terms, day, input.amount, split, role === ROLES.owner)
    : null
  if (
    !Number.isSafeInteger(input.amount) ||
    input.amount <= 0 ||
    input.amount > balance ||
    input.date < (loan.issued ?? day) ||
    input.date > day
  )
    throw new Error('Check amount and date')
  const payment: Payment = {
    ...input,
    id: 'RC-' + String(10001 + book.payments.length),
    agent: role === ROLES.collector ? COLLECTOR : OWNER,
    loan: loan.id,
    balance: balance - input.amount,
    status: 'Posted',
  }
  if (result) {
    payment.previousPlan = loan.installments
    payment.mode = split.mode
    payment.postedRevision = loan.revision = (loan.revision ?? 0) + 1
    payment.principalPaid = result.principal
    payment.interestPaid = result.interest
    payment.balance = result.balance
    loan.installments = result.rows
  }
  book.payments.unshift(payment)
  return payment
}
export function correct(
  book: Book,
  role: Role,
  id: string,
  action: 'Requested' | 'Reversed' | 'Declined',
  reason: string,
  day: string,
) {
  const item = visibleBook(book, role).payments.find((p) => p.id === id)
  if (!item || !canEnter(book, role)) throw new Error('Access denied')
  const loan = book.loans.find((l) => l.id === item.loan)!
  if (item.method === 'Renewal') throw new Error('Access denied')
  if (
    item.previousPlan &&
    action !== 'Declined' &&
    book.payments.some(
      (p) =>
        p.loan === item.loan &&
        p.status !== 'Reversed' &&
        (p.postedRevision ?? 0) > item.postedRevision!,
    )
  )
    throw new Error('Reverse later activity first')
  if (action === 'Requested') {
    if (
      item.status !== 'Posted' ||
      !reason.trim() ||
      (role === ROLES.collector && item.agent !== COLLECTOR)
    )
      throw new Error('Check correction')
    item.reason = reason.trim()
  } else {
    if (role !== ROLES.owner || item.status !== 'Requested') throw new Error('Access denied')
    if (action === 'Reversed') {
      item.reversedOn = day
      if (item.previousPlan) {
        loan.installments = item.previousPlan.map((row, i) => ({
          ...row,
          date: loan.installments![i]!.date,
        }))
        loan.revision = loan.revision! + 1
      }
    }
  }
  item.status = action
}
export function transition(
  loan: Loan,
  target: 'Approved' | 'Active' | 'Cancelled',
  day: string,
  method = '',
  ref = '',
) {
  if (target === 'Active' && loan.stage === 'Approved' && method && loan.first >= day) {
    loan.issued = day
    loan.method = method
    loan.ref = ref
  } else if (
    !(target === 'Approved' && loan.stage === 'Draft') &&
    !(target === 'Cancelled' && ['Draft', 'Approved'].includes(loan.stage))
  )
    throw new Error('Invalid transition')
  loan.stage = target
}
export function companyTotals(book: Book, day: string) {
  const running = book.loans
    .filter((l) => l.stage === 'Active')
    .map((l) => position(book, l, day))
    .filter((l) => l.balance > 0)
  return book.companies.map((c) =>
    c.id !== HOME
      ? c
      : {
          ...c,
          customers: book.customers.length,
          loans: running.length,
          outstanding: running.reduce((n, p) => n + p.balance, 0),
          collected: book.payments.reduce(
            (n, p) =>
              n +
              (p.method !== 'Renewal' && p.date >= advance(day, -29) && p.status !== 'Reversed'
                ? p.amount
                : 0),
            0,
          ),
        },
  )
}

export function applyRenewal(book: Book, loan: Loan, day: string) {
  if (!loan.previous) return
  const old = book.loans.find((l) => l.id === loan.previous && l.customer === loan.customer)
  const p = old?.terms.policy
  if (
    !old ||
    !p ||
    p.renewal === 'disabled' ||
    old.stage !== 'Active' ||
    !position(book, old, day).balance ||
    book.payments.some((v) => v.loan === old.id && v.status === 'Requested')
  )
    throw new Error('Check product rules')
  if (p.renewal === 'offset') {
    if (loan.payoff !== settlement(old.installments!, p, day))
      throw new Error('Check amount and date')
    postPayment(
      book,
      old,
      ROLES.owner,
      { amount: loan.payoff, date: day, method: 'Renewal', reference: loan.id, note: '' },
      day,
      { mode: 'settle' },
    )
  }
}
export function visit(
  loan: Loan,
  day: string,
  reason: string,
  followUp: string | undefined,
  extend: boolean,
) {
  const prior = loan.visits ?? []
  const rows = loan.installments!
  const first = rows.findIndex((r) => r.date <= day && remaining(r))
  if (first < 0) throw new Error('No installment due')
  if (extend) {
    if (loan.terms.policy?.missed !== 'extend' || prior.some((v) => v.extended && v.date === day))
      throw new Error('Check product rules')
    const last = dueDate(
      loan.first,
      loan.terms,
      rows.length + prior.filter((v) => v.extended).length,
      rows.at(-1)!.date,
    )
    loan.installments = rows.map((r, i) =>
      i < first ? r : { ...r, date: rows[i + 1]?.date ?? last },
    )
    loan.revision = (loan.revision ?? 0) + 1
  }
  loan.visits = [{ date: day, reason, followUp, extended: extend }, ...prior]
}

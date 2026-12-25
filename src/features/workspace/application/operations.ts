import { advance, paid, interest, position, COLLECTOR, HOME, OWNER } from '../domain/book'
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
) {
  const scoped = visibleBook(book, role)
  if (!canEnter(book, role) || !scoped.loans.includes(loan) || loan.stage !== 'Active')
    throw new Error('Access denied')
  const balance = loan.principal + interest(loan) - paid(book, loan.id)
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
    if (action === 'Reversed') item.reversedOn = day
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
            (n, p) => n + (p.date >= advance(day, -29) && p.status !== 'Reversed' ? p.amount : 0),
            0,
          ),
        },
  )
}

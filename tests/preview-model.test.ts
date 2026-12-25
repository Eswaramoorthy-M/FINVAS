// @vitest-environment jsdom
import { test, expect } from 'vitest'
import { ROLES } from '@/features/auth/domain/access'
import {
  advance,
  fromPaise,
  interest,
  paid,
  schedule,
  sum,
  toPaise,
  today,
  position,
} from '@/features/workspace/domain/book'
import {
  correct,
  postPayment,
  transition,
  visibleBook,
} from '@/features/workspace/application/operations'
import { previewStore } from '@/infrastructure/demo/preview-store'

const fixture = () => previewStore(sessionStorage).reset()
test('monthly dates retain their anchor after a short February', () => {
  const loan = fixture().loans[2]!
  loan.first = '2024-01-31'
  expect(
    schedule(loan, 0, loan.first)
      .slice(0, 3)
      .map((row) => row.date),
  ).toEqual(['2024-01-31', '2024-02-29', '2024-03-31'])
  expect(advance('2025-01-31', 0, 1)).toBe('2025-02-28')
})
test('flat rate rounds half up once and remainders reach the last installment', () => {
  const loan = fixture().loans[0]!
  loan.principal = toPaise('100.10')
  expect(fromPaise(interest(loan))).toBe('5.01')
  const rows = schedule(loan, 351, loan.first)
  expect(rows[0]!.remaining).toBe(0)
  expect(rows[1]!.applied).toBe(2)
  expect(sum(rows, (r) => r.remaining)).toBe(10511 - 351)
  expect(sum(rows, (r) => r.base)).toBe(10010)
  expect(sum(rows, (r) => r.fee)).toBe(501)
  expect(toPaise('1.234')).toBe(0)
})
test('only issued loans have a collectible balance and require approval first', () => {
  const book = fixture()
  const loan = book.loans.find((l) => l.stage === 'Draft')!
  loan.first = today()
  expect(position(book, loan, today()).due).toBe(0)
  expect(() => transition(loan, 'Active', today(), 'Cash')).toThrow()
  transition(loan, 'Approved', today())
  transition(loan, 'Active', today(), 'Cash')
  expect(position(book, loan, today()).due).toBeGreaterThan(0)
  expect(() => transition(loan, 'Cancelled', today())).toThrow()
})
test('collector cannot post outside assignments or reverse a receipt', () => {
  const book = fixture(),
    day = today()
  const assigned = visibleBook(book, ROLES.collector).loans
  const loan = assigned[0]!
  const other = book.loans.find((l) => l.stage === 'Active' && !assigned.includes(l))!
  const input = { amount: 1500, date: day, method: 'Cash', reference: '', note: '' }
  expect(() => postPayment(book, other, ROLES.collector, input, day)).toThrow()
  expect(() =>
    postPayment(book, loan, ROLES.collector, { ...input, amount: loan.principal * 3 }, day),
  ).toThrow()
  const before = paid(book, loan.id)
  const payment = postPayment(book, loan, ROLES.collector, input, day)
  correct(book, ROLES.collector, payment.id, 'Requested', 'Wrong amount', day)
  expect(paid(book, loan.id)).toBe(before + 1500)
  expect(() => correct(book, ROLES.collector, payment.id, 'Reversed', '', day)).toThrow()
  correct(book, ROLES.owner, payment.id, 'Reversed', '', day)
  expect(paid(book, loan.id)).toBe(before)
  expect(() => correct(book, ROLES.owner, payment.id, 'Reversed', '', day)).toThrow()
})

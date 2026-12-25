// @vitest-environment jsdom
import { test, expect } from 'vitest'
import {
  cashBalance,
  companyRotation,
  irrupu,
  receiptIntake,
} from '@/features/workspace/domain/irrupu'
import { COLLECTOR, OWNER } from '@/features/workspace/domain/book'
import type { Payment } from '@/features/workspace/domain/book'
import { previewStore } from '@/infrastructure/demo/preview-store'
import {
  postCash,
  postExpense,
  reviewCash,
  visibleBook,
} from '@/features/workspace/application/operations'
import { ROLES } from '@/features/auth/domain/access'

const date = '2028-04-10',
  tomorrow = '2028-04-11'
function payment(method: string, amount: number): Payment {
  return {
    method,
    amount,
    date,
    agent: COLLECTOR,
    loan: 'LN',
    status: 'Posted',
    balance: 0,
    note: '',
    id: 'RC',
    reference: '',
  }
}
test('cash, UPI and bank payments stay independent across reversals and renewal offsets', () => {
  const receipts = receiptIntake([
    { ...payment('Cash', 15000), status: 'Reversed', reversedOn: tomorrow },
    payment('Cash', 10000),
    payment('UPI', 9000),
    payment('Bank transfer', 3000),
    payment('Renewal', 900000),
  ])
  const costs = [
    {
      id: 'E',
      amount: 1000,
      agent: COLLECTOR,
      category: 'Fuel' as const,
      method: 'UPI' as const,
      note: 'Fuel',
      reference: 'A',
      date,
      reversedOn: tomorrow,
    },
  ]
  const today = irrupu(receipts, costs, date, date, COLLECTOR)
  expect(today.channels.map((c) => [c.method, c.net])).toEqual([
    ['Cash', 25000],
    ['UPI', 8000],
    ['Bank transfer', 3000],
  ])
  expect(today.net).toBe(36000)
  expect(irrupu(receipts, costs, tomorrow, tomorrow, COLLECTOR).net).toBe(-14000)
  expect(irrupu(receipts, costs, date, tomorrow, 'All').net).toBe(22000)
  expect(irrupu(receipts, costs, date, tomorrow, OWNER).net).toBe(0)
})
test('confirmed collector cash funds only the net amount released to the next borrower', () => {
  const book = previewStore(sessionStorage).reset()
  book.movements = []
  book.payments = [payment('Cash', 100000), payment('Bank transfer', 200000)]
  const loan = book.loans[0]!
  book.loans = []
  postExpense(
    book,
    ROLES.collector,
    { amount: 10000, date, method: 'Cash', note: 'Round', category: 'Travel', reference: '' },
    date,
  )
  postCash(
    book,
    ROLES.collector,
    { amount: 90000, date, kind: 'Handover', reference: 'Front desk' },
    date,
  )
  expect(cashBalance(book, COLLECTOR)).toBe(0)
  expect(cashBalance(book, OWNER)).toBe(0)
  expect(() =>
    postCash(
      book,
      ROLES.collector,
      { amount: 1, date, kind: 'Handover', reference: 'Repeat' },
      date,
    ),
  ).toThrow()
  expect(visibleBook(book, ROLES.platform).expenses).toEqual([])
  reviewCash(book, ROLES.owner, 'accept_cash', book.movements[0]!.id, '', tomorrow)
  expect(cashBalance(book, OWNER)).toBe(90000)
  book.loans.push({
    ...loan,
    principal: 100000,
    payoff: 5000,
    upfront: 10000,
    method: 'Cash',
    issued: tomorrow,
  })
  expect(cashBalance(book, OWNER)).toBe(5000)
  expect(companyRotation(book, date, date).transfers).toBe(0)
  expect(companyRotation(book, tomorrow, tomorrow)).toMatchObject({
    transfers: 90000,
    disbursed: 85000,
    change: 5000,
  })
})

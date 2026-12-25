import { expect, test } from 'vitest'
import { schedule, sum, netCash } from '@/features/workspace/domain/book'
import type { Loan, Product } from '@/features/workspace/domain/book'
import { allocate, defaults, plan, remaining, checkPolicy } from '@/features/workspace/domain/vatti'
import { visit } from '@/features/workspace/application/operations'

const daily: Product = {
  id: 'P',
  name: 'Daily',
  frequency: 'Daily',
  interval: 1,
  count: 100,
  rate: 1000,
  version: 1,
  active: true,
  policy: { ...defaults, upfront: true, excluded: [7], holidays: ['2028-01-03'], grace: 2 },
}
function makeLoan(terms: Product): Loan {
  const principal = 1000000,
    first = '2028-01-01'
  const { rows, upfront } = plan(terms, principal, first)
  return {
    id: 'L',
    customer: 'A',
    terms,
    first,
    principal,
    stage: 'Active',
    installments: rows,
    upfront,
  }
}
test('100 days with upfront deduction, Sunday and holiday exclusions and grace', () => {
  const l = makeLoan(daily)
  expect(netCash(l)).toBe(900000)
  expect(l.installments).toHaveLength(100)
  expect(l.installments!.every((r) => r.base === 10000 && r.fee === 0)).toBe(true)
  expect(l.installments![1]!.date).toBe('2028-01-04')
  expect(schedule(l, 0, '2028-01-03')[0]!.state).toBe('Grace period')
  expect(schedule(l, 0, '2028-01-04')[0]!.state).toBe('Overdue')
  expect(() => visit(l, l.first, 'Closed', undefined, true)).toThrow()
  visit(l, l.first, 'Closed', '2028-01-04', false)
  expect(l.installments![0]!.date).toBe(l.first)
  expect(l.visits?.[0]?.followUp).toBe('2028-01-04')
})
test('20 weekly installments use full term interest with Monday collections', () => {
  const terms: Product = {
    ...daily,
    frequency: 'Weekly',
    interval: 7,
    count: 20,
    policy: { ...defaults, weekday: 1, advance: false },
  }
  const { rows } = plan(terms, 2000000, '2028-01-01')
  expect(rows.map((r) => r.date).slice(0, 2)).toEqual(['2028-01-03', '2028-01-10'])
  expect(rows.every((r) => remaining(r) === 110000)).toBe(true)
  expect(() => allocate(rows, terms, '2028-01-01', 110000, { mode: 'auto' }, false)).toThrow()
  const payment = allocate(
    rows,
    terms,
    '2028-01-03',
    65000,
    { mode: 'both', principal: 55000 },
    false,
  )
  expect(payment).toMatchObject({ interest: 10000, principal: 55000, balance: 2135000 })
  expect(sum(payment.rows, remaining)).toBe(payment.balance)
})
test('monthly leap dates and per-period rounding choices', () => {
  const m: Product = {
    ...daily,
    frequency: 'Monthly',
    count: 3,
    rate: 200,
    policy: { ...defaults, monthDay: 32, ratePeriod: 'cycle', rounding: 'rupee' },
  }
  const schedule = plan(m, 102500, '2028-01-10')
  expect(schedule.rows.map((r) => r.date)).toEqual(['2028-01-31', '2028-02-29', '2028-03-31'])
  expect(schedule.interest).toBe(6300)
  expect(
    plan({ ...m, policy: { ...m.policy!, rounding: 'paise' } }, 102500, '2028-01-10').interest,
  ).toBe(6150)
  expect(sum(schedule.rows, (r) => r.base)).toBe(102500)
})
test('reject inconsistent calendars, settlement and payment settings', () => {
  for (const override of [
    { grace: -1 },
    { monthDay: 33 },
    { excluded: [0] },
    { holidays: ['2028-02-30'] },
    { upfront: true, settlement: 'due_only' as const },
    { repayment: 'flexible' as const, partial: false },
  ]) {
    expect(() => checkPolicy({ ...defaults, ...override }, 'Monthly')).toThrow(
      'Check product rules',
    )
  }
})

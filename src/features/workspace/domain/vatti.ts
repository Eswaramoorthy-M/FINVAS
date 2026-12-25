import type { Product, Frequency } from './book'
import { advance, sum } from './book'

export type Policy = {
  rounding: 'paise' | 'rupee'
  repayment: 'installments' | 'interest_only' | 'flexible'
  ratePeriod: 'term' | 'cycle'
  basis: 'flat' | 'reducing'
  upfront: boolean
  allocation: 'principal' | 'interest'
  manualSplit: boolean
  partial: boolean
  advance: boolean
  settlement: 'disabled' | 'full' | 'due_only'
  renewal: 'disabled' | 'separate' | 'offset'
  missed: 'carry' | 'extend'
  grace: number
  offset: number
  weekday: number
  monthDay: number
  excluded: number[]
  holidays: string[]
  minimum: number
  maximum: number
}
export const defaults: Policy = {
  rounding: 'paise',
  repayment: 'installments',
  ratePeriod: 'term',
  basis: 'flat',
  upfront: false,
  allocation: 'principal',
  manualSplit: true,
  partial: true,
  advance: true,
  settlement: 'full',
  renewal: 'disabled',
  missed: 'carry',
  grace: 0,
  offset: 1,
  weekday: 0,
  monthDay: 0,
  excluded: [],
  holidays: [],
  minimum: 1,
  maximum: 99999999900,
}
export type Due = { date: string; base: number; fee: number; paidBase?: number; paidFee?: number }
export type PayMode = 'auto' | 'principal' | 'interest' | 'both' | 'settle'
export type Split = { mode: PayMode; principal?: number }
export function checkPolicy(p: Policy, frequency: Frequency) {
  if (
    ![p.minimum, p.maximum, p.weekday, p.monthDay, p.offset, p.grace, ...p.excluded].every(
      Number.isSafeInteger,
    ) ||
    p.offset < 0 ||
    p.offset > 365 ||
    p.grace < 0 ||
    p.grace > 365 ||
    p.weekday < 0 ||
    p.weekday > 7 ||
    p.monthDay < 0 ||
    p.monthDay > 32 ||
    p.excluded.some((d) => d < 1 || d > 7) ||
    p.minimum < 1 ||
    p.maximum < p.minimum ||
    p.maximum > 99999999900 ||
    p.excluded.length >= 7 ||
    p.holidays.length > 366 ||
    p.holidays.some(
      (d) =>
        !/^\d{4}-\d{2}-\d{2}$/.test(d) || !Number.isFinite(Date.parse(d)) || advance(d, 0) !== d,
    ) ||
    (p.weekday && frequency !== 'Weekly') ||
    (p.monthDay && frequency !== 'Monthly') ||
    (p.upfront &&
      (p.basis !== 'flat' || p.repayment !== 'installments' || p.settlement === 'due_only')) ||
    (p.basis === 'reducing' && p.ratePeriod !== 'cycle') ||
    (p.repayment === 'flexible' && !p.partial) ||
    (p.renewal === 'offset' && p.settlement === 'disabled')
  )
    throw new Error('Check product rules')
}
const weekday = (date: string) => new Date(date + 'T00:00:00Z').getUTCDay() || 7
export function dueDate(first: string, product: Product, index: number, previous?: string) {
  const p = product.policy ?? defaults
  let d = first
  if (product.frequency === 'Monthly') {
    const wanted = p.monthDay || Number(first.slice(-2))
    const start = advance(
      first.slice(0, 8) + '01',
      0,
      index + (wanted < Number(first.slice(-2)) ? 1 : 0),
    )
    const last = advance(start, -1, 1)
    d = wanted > Number(last.slice(-2)) ? last : advance(start, wanted - 1)
  } else if (product.frequency === 'Weekly') {
    d = advance(first, index * 7 + (p.weekday ? (p.weekday - weekday(first) + 7) % 7 : 0))
  } else if (previous) d = advance(previous, product.interval)
  if (previous && d <= previous) d = advance(previous, 1)
  for (let i = 0; i < 3000; i++) {
    if (!p.excluded.includes(weekday(d)) && !p.holidays.includes(d)) return d
    d = advance(d, 1)
  }
  throw new Error('Check product rules')
}
function charge(principal: number, product: Product) {
  const unit = product.policy?.rounding === 'rupee' ? 100n : 1n
  return Number(
    ((BigInt(principal) * BigInt(product.rate) + 5000n * unit) / (10000n * unit)) * unit,
  )
}
export function plan(product: Product, principal: number, first: string) {
  const p = product.policy ?? defaults
  checkPolicy(p, product.frequency)
  const count = product.count
  if (
    !Number.isSafeInteger(principal) ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > 365 ||
    !Number.isInteger(product.rate) ||
    product.rate < 0 ||
    product.rate > 99999 ||
    !Number.isInteger(product.interval) ||
    product.interval < 1 ||
    product.interval > 365 ||
    principal < Math.max(count, p.minimum) ||
    principal > p.maximum ||
    !first
  )
    throw new Error('Check amount and date')
  const part = (total: number, i: number) =>
    Math.floor(total / count) + (i === count - 1 ? total % count : 0)
  const total = charge(principal, product)
  const upfront = p.upfront ? total * (p.ratePeriod === 'cycle' ? count : 1) : 0
  if (upfront >= principal) throw new Error('Deduction must be less than principal')
  let previous: string | undefined
  let opening = principal
  const rows: Due[] = []
  for (let i = 0; i < count; i++) {
    const date = dueDate(first, product, i, previous)
    const base =
      p.repayment === 'installments' ? part(principal, i) : i === count - 1 ? principal : 0
    const fee = p.upfront
      ? 0
      : p.ratePeriod === 'term'
        ? part(total, i)
        : charge(p.basis === 'reducing' ? opening : principal, product)
    if (!base && !fee) throw new Error('Check product rules')
    rows.push({ date, base, fee, paidBase: 0, paidFee: 0 })
    previous = date
    opening -= base
  }
  return { rows, upfront, interest: sum(rows, (r) => r.fee) }
}
export const unpaidBase = (r: Due) => r.base - (r.paidBase ?? 0)
export const unpaidFee = (r: Due) => r.fee - (r.paidFee ?? 0)
export const remaining = (r: Due) => unpaidBase(r) + unpaidFee(r)
export function settlement(rows: Due[], p: Policy, day: string) {
  return sum(
    rows,
    (r) => unpaidBase(r) + (r.date <= day || p.settlement !== 'due_only' ? unpaidFee(r) : 0),
  )
}
// Demo and review use this projection. Cloud writes recompute it from the locked agreement.
export function allocate(
  rows: Due[],
  product: Product,
  day: string,
  amount: number,
  split: Split,
  owner: boolean,
) {
  const p = product.policy!
  const settle = split.mode === 'settle'
  const invalid = () => {
    throw new Error('Payment does not match product rules')
  }
  if (!Number.isSafeInteger(amount) || amount <= 0) invalid()
  if (settle && (!owner || p.settlement === 'disabled' || amount !== settlement(rows, p, day)))
    invalid()
  if (!settle && (!p.partial || !p.manualSplit) && split.mode !== 'auto') invalid()
  let principal = 0,
    interest = 0,
    left = amount
  let wanted =
    split.mode === 'both' ? (split.principal ?? 0) : split.mode === 'principal' ? amount : 0
  if (split.mode === 'both' && !(Number.isSafeInteger(wanted) && wanted > 0 && wanted < amount))
    invalid()
  const manual = ['both', 'principal', 'interest'].includes(split.mode)
  const outstanding = sum(rows, unpaidBase)
  const changes: { number: number; date: string; allocated: number }[] = []
  const next = rows.map((old, i) => {
    const r: Due = {
      date: old.date,
      base: old.base,
      fee: old.fee,
      paidBase: old.paidBase ?? 0,
      paidFee: old.paidFee ?? 0,
    }
    const future = r.date > day
    if (settle && future && p.settlement === 'due_only') r.fee = r.paidFee!
    const limitP = !future || settle || p.advance || p.repayment === 'flexible' ? unpaidBase(r) : 0
    const limitI = !future || settle || (p.advance && p.basis !== 'reducing') ? unpaidFee(r) : 0
    const a = manual
      ? Math.min(wanted, limitP)
      : Math.min(limitP, Math.max(0, left - (p.allocation === 'interest' ? limitI : 0)))
    const b = manual ? Math.min(left - wanted, limitI) : Math.min(left - a, limitI)
    if (!settle && !p.partial && a + b > 0 && a + b !== remaining(r)) invalid()
    if (a + b) changes.push({ number: i + 1, date: r.date, allocated: a + b })
    if (manual) wanted -= a
    left -= a + b
    principal += a
    interest += b
    r.paidBase! += a
    r.paidFee! += b
    return r
  })
  if (left !== 0) invalid()
  let opening = outstanding - principal
  for (const r of next) {
    if (r.date <= day) continue
    if (!settle && p.basis === 'reducing')
      r.fee = Math.min(r.fee, Math.max(r.paidFee!, charge(opening, product)))
    opening -= unpaidBase(r)
  }
  const balance = sum(next, remaining)
  if (
    !settle &&
    !balance &&
    rows.some((r) => r.date > day && remaining(r)) &&
    (!owner || p.settlement !== 'full')
  )
    invalid()
  return { rows: next, changes, balance, principal, interest }
}

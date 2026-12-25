import {
  HOME,
  OWNER,
  advance,
  dateAt,
  fromPaise,
  serial,
  schedule,
  today,
} from '@/features/workspace/domain/book'
import type { Book, Loan, Product } from '@/features/workspace/domain/book'
import type { DemoStore } from '@/features/workspace/application/operations'
import { customers, tenants } from './local-demo'

function seed(): Book {
  const day = today()
  const products: Product[] = [
    {
      id: 'PR-01',
      name: 'Daily Flex',
      frequency: 'Daily',
      interval: 1,
      count: 30,
      rate: 500,
      active: true,
      version: 1,
    },
    {
      id: 'PR-02',
      name: 'Weekly Plus',
      frequency: 'Weekly',
      interval: 7,
      count: 12,
      rate: 800,
      active: true,
      version: 1,
    },
    {
      id: 'PR-03',
      name: 'Monthly Growth',
      frequency: 'Monthly',
      interval: 1,
      count: 6,
      rate: 1000,
      active: true,
      version: 1,
    },
    {
      id: 'PR-04',
      name: 'Fortnight Flex',
      frequency: 'Custom',
      interval: 14,
      count: 8,
      rate: 600,
      active: true,
      version: 1,
    },
  ]
  const book: Book = {
    companies: tenants.map((name, i) => ({
      id: [HOME, 'NG', 'VG'][i]!,
      name,
      city: ['Chennai', 'Coimbatore', 'Madurai'][i]!,
      owner: ['Priya Nair', 'Aditya Rao', 'Selvi Kumar'][i]!,
      email: ['tenant', 'aditya', 'selvi'][i] + '@example.test',
      active: i !== 2,
      invited: false,
      customers: [12, 32, 18][i]!,
      loans: [10, 24, 11][i]!,
      outstanding: [0, 96500000, 38100000][i]!,
      collected: [0, 18600000, 5100000][i]!,
    })),
    staff: ['Ravi Raj', 'Divya Menon', 'Manoj Suresh'].map((name, i) => ({
      id: 'ST-0' + (i + 1),
      name,
      email: ['collector', 'divya', 'manoj'][i] + '@example.test',
      active: true,
      invited: false,
    })),
    customers: customers.map((name, i) => ({
      name,
      id: 'KV-' + (1001 + i),
      area: ['Adyar', 'Mylapore', 'T. Nagar', 'Velachery', 'Guindy', 'Anna Nagar'][i % 6]!,
      email: '',
      phone: '00000' + (10001 + i),
      agent: 'ST-0' + ((i % 3) + 1),
    })),
    products,
    loans: [],
    movements: [
      {
        id: 'CH-10001',
        agent: OWNER,
        date: day,
        amount: 10000000,
        kind: 'Deposit',
        reference: 'Demo',
        status: 'Posted',
      },
    ],
    expenses: [],
    payments: [],
    events: [],
    settings: {
      platform: 'FinVas',
      branch: 'Chennai Central',
      phone: '0000000000',
      receipt: 'Thank you for your payment.',
    },
  }
  const specs = [
    // Product, principal (rupees), installment due today, missed installments
    [0, 30000, 12, 0],
    [1, 60000, 5, 0],
    [2, 120000, 3, 0],
    [0, 24000, 16, 2],
    [0, 18000, 6, 1],
    [3, 40000, 3, 0],
    [1, 48000, 6, 0],
    [0, 15000, 8, 0],
    [2, 90000, 4, 1],
    [0, 36000, 20, 0],
    [0, 12000, 14, 0],
    [1, 72000, 5, 0],
  ]
  specs.forEach((s, i) => {
    const [type, amount, n, missed] = s as [number, number, number, number]
    const terms = products[type]!
    const first = dateAt(day, terms, -n)
    const loan: Loan = {
      id: serial('LN', 1201 + i),
      customer: book.customers[i]!.id,
      terms: { ...terms },
      principal: amount * 100,
      first,
      stage: 'Active',
      issued: advance(first, -1),
      method: 'Bank transfer',
      ref: 'DEMO-' + (123 + i),
    }
    book.loans.push(loan)
    const rows = schedule(loan, 0, day)
    let balance = rows.reduce((a, r) => a + r.amount, 0)
    for (const row of rows) {
      if (
        row.number > n - missed + (i === 6 || i === 1 || i === 7 || i === 10 ? 1 : 0) ||
        row.date > day
      )
        break
      const value = i === 10 && row.number === n + 1 ? 20000 : row.amount
      balance -= value
      book.payments.push({
        id: 'RC-' + (10001 + book.payments.length),
        loan: loan.id,
        agent: book.customers[i]!.agent,
        amount: value,
        date: row.date,
        method: ['Cash', 'UPI', 'Bank transfer'][i % 3]!,
        reference: i % 3 ? 'DEMO-' + (1001 + book.payments.length) : '',
        note: '',
        balance,
        status: 'Posted',
      })
    }
  })
  book.payments.reverse().sort((a, b) => b.date.localeCompare(a.date))
  book.loans.push(
    {
      ...book.loans[0]!,
      id: 'LN-1213',
      stage: 'Draft',
      issued: undefined,
      first: advance(day, 1),
      method: '',
      ref: '',
      principal: 1000000,
    },
    {
      ...book.loans[1]!,
      id: 'LN-1214',
      stage: 'Approved',
      issued: undefined,
      first: advance(day, 7),
      method: '',
      ref: '',
      principal: 2400000,
    },
  )
  book.events = book.payments.slice(0, 6).map((p) => ({
    actor: book.staff.find((s) => s.id === p.agent)?.name ?? OWNER,
    platform: false,
    action: 'Payment recorded',
    detail: p.id + ' · ₹' + fromPaise(p.amount),
    at: p.date + 'T05:30:00Z',
  }))
  book.events.push({
    actor: 'Arun Kumar',
    platform: true,
    action: 'Company suspended',
    detail: tenants[2]!,
    at: advance(day, -2) + 'T04:10:00Z',
  })
  return book
}
export function previewStore(storage: Storage): DemoStore {
  const key = 'finvas.preview.v1'
  function write(data: Book) {
    storage.setItem(key, JSON.stringify(data))
  }
  function reset() {
    const data = seed()
    write(data)
    return data
  }
  return {
    read() {
      const data = storage.getItem(key)
      if (!data) return reset()
      const saved = JSON.parse(data) as Book
      saved.expenses ??= []
      saved.movements ??= []
      return saved
    },
    write,
    reset,
  }
}

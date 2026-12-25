import { formatMoney } from '@/i18n/format'
import { useState } from 'react'
import { Download, Printer } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { advance, today, fromPaise, sum, OWNER, netCash, frequencies } from '../domain/book'
import { useDesk } from './context'
import { Table, Directory, Title, Summary, Pick, Tabs, copy, money, dateLabel } from './ui'
function download(name: string, headers: string[], rows: string[][]) {
  const quote = (v: string) =>
    '"' + (/^[\s]*[=+@-]/.test(v) ? "'" : '') + v.replaceAll('"', '""') + '"'
  const file = new Blob(
    ['\uFEFF' + [headers.map(copy), ...rows].map((r) => r.map(quote).join(',')).join('\r\n')],
    { type: 'text/csv;charset=utf-8' },
  )
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file)
  a.download = 'finvas-' + name + '.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
export function Reports() {
  const { day, platform, path, data, positions, collector, agent, person, open, change } = useDesk()
  const [start, from] = useState(advance(day, -29)),
    [end, to] = useState(day)
  const [who, staff] = useState('All'),
    [customer, choose] = useState('All'),
    [product, select] = useState('All')
  const [frequency, setFrequency] = useState('All')
  const [mode, set] = useState(path === 'ledger' ? 'All' : 'Payments')
  const audit = path === 'audit',
    ledger = path === 'ledger'
  const heading = audit ? 'Audit log' : ledger ? 'Ledger' : 'Reports'
  const filter = (date: string) => date >= start && date <= end
  const matching = positions.filter(
    (p) =>
      (customer === 'All' || p.borrower.id === customer) &&
      (product === 'All' || p.loan.terms.id === product) &&
      (frequency === 'All' || p.loan.terms.frequency === frequency),
  )
  const issued = matching.filter((p) => p.loan.issued && filter(p.loan.issued))
  const transactions = matching
    .flatMap((p) =>
      data.payments
        .filter(
          (r) =>
            r.loan === p.loan.id &&
            (!collector || r.agent === agent) &&
            (who === 'All' || r.agent === who),
        )
        .flatMap((r) => {
          const row = {
            loan: r.loan,
            person: p.borrower.name,
            reference: r.id,
            by: r.collectorName ?? person(r.agent),
            method: r.method,
            frequency: p.loan.terms.frequency,
            base: r.principalPaid,
            fee: r.interestPaid,
            upfront: 0,
          }
          return [
            {
              ...row,
              kind: r.method === 'Renewal' ? 'Renewal' : 'Payments',
              date: r.date,
              amount: r.amount,
            },
            ...(r.reversedOn
              ? [{ ...row, kind: 'Reversals', date: r.reversedOn, amount: -r.amount }]
              : []),
          ]
        }),
    )
    .filter((r) => filter(r.date))
  const cash = transactions.filter((r) => r.method !== 'Renewal')
  const entries = [
    ...transactions,
    ...(!collector && who === 'All'
      ? issued.map(({ loan, borrower }) => ({
          kind: 'Disbursements',
          loan: loan.id,
          person: borrower.name,
          reference: loan.ref || loan.id,
          by: person(OWNER),
          date: loan.issued!,
          method: loan.method!,
          amount: -netCash(loan),
          frequency: loan.terms.frequency,
          base: undefined,
          fee: undefined,
          upfront: loan.upfront ?? 0,
        }))
      : []),
  ]
    .filter((r) => mode === 'All' || r.kind === mode)
    .sort((a, b) => b.date.localeCompare(a.date))
  const companies = data.companies
  const headers = audit
    ? ['Date', 'Staff', 'Activity', 'Details']
    : platform
      ? ['Company', 'Customers', 'Active loans', 'Outstanding', 'Collected']
      : [
          'Date',
          'Reference',
          'Customer',
          'Activity',
          'Staff',
          'Method',
          'Amount',
          'Frequency',
          'Principal',
          'Interest',
          'Deducted upfront',
        ]
  const rows = audit
    ? data.events
        .filter((e) => filter(today(new Date(e.at))))
        .map((e) => [
          e.at,
          e.actor,
          copy(e.action === 'reports.export' ? 'CSV exported' : e.action),
          e.detail,
        ])
    : platform
      ? companies.map((c) => [
          c.name,
          String(c.customers),
          String(c.loans),
          fromPaise(c.outstanding),
          fromPaise(c.collected),
        ])
      : entries.map((r) => [
          r.date,
          r.reference,
          r.person,
          copy(r.kind),
          r.by,
          copy(r.method),
          fromPaise(r.amount),
          copy(r.frequency),
          r.base === undefined ? '' : fromPaise(Math.sign(r.amount) * r.base),
          r.fee === undefined ? '' : fromPaise(Math.sign(r.amount) * r.fee),
          r.upfront ? fromPaise(r.upfront) : '',
        ])
  const categories = [
    'All',
    'Payments',
    'Reversals',
    ...(!collector ? ['Disbursements', 'Renewal'] : []),
  ]
  const platformReport = platform && !audit
  const [q, setQ] = useState('')
  const csvRows = rows.filter((row) => row.join(' ').toLowerCase().includes(q.trim().toLowerCase()))
  return (
    <>
      <Title
        title={heading}
        description={
          platformReport
            ? 'Outstanding balances and collections over the last 30 days.'
            : collector
              ? 'Your collection history'
              : ' '
        }
      >
        <Button variant="outline" onClick={() => window.print()}>
          <Printer />
          {copy('Print')}
        </Button>
        <Button
          disabled={!csvRows.length}
          onClick={() => {
            download(path, headers, csvRows)
            change('CSV exported', heading + ' · ' + csvRows.length, () => {}, { op: 'export' })
          }}
        >
          <Download />
          {copy('Export CSV')}
        </Button>
      </Title>
      {!platformReport && (
        <div className="filters">
          <label>
            {copy('From')}
            <input type="date" value={start} max={end} onChange={(e) => from(e.target.value)} />
          </label>
          <label>
            {copy('To')}
            <input
              type="date"
              value={end}
              min={start}
              max={day}
              onChange={(e) => to(e.target.value)}
            />
          </label>
          {!audit && (
            <>
              <Pick
                label="Frequency"
                value={frequency}
                onChange={setFrequency}
                options={[['All', copy('All frequencies')], ...frequencies]}
              />
              <Pick
                label="Customer"
                value={customer}
                onChange={choose}
                options={[
                  ['All', copy('All customers')],
                  ...data.customers.map((c) => [c.id, c.name] as [string, string]),
                ]}
              />
              {!collector && (
                <>
                  <Pick
                    label="Product"
                    value={product}
                    onChange={select}
                    options={[
                      ['All', copy('All products')],
                      ...data.products.map((c) => [c.id, c.name] as [string, string]),
                    ]}
                  />
                  <Pick
                    label="Collector"
                    value={who}
                    onChange={(v) => {
                      staff(v)
                      if (v !== 'All') set('Payments')
                    }}
                    options={[
                      ['All', copy('All staff')],
                      [OWNER, person(OWNER)],
                      ...data.staff.map((c) => [c.id, c.name] as [string, string]),
                    ]}
                  />
                </>
              )}
            </>
          )}
        </div>
      )}
      {start > end && <p role="alert">{copy('Check the date range')}</p>}
      {!audit && (
        <Summary
          items={
            platform
              ? [
                  ['Companies', companies.length],
                  ['Outstanding', money(sum(companies, (r) => r.outstanding))],
                  ['Collected', money(sum(companies, (r) => r.collected))],
                ]
              : [
                  ['Collected', money(sum(cash, (r) => Math.max(0, r.amount)))],
                  ['Reversals', money(-sum(cash, (r) => Math.min(0, r.amount)))],
                  ['Net collections', money(sum(cash, (r) => r.amount))],
                  [
                    'Principal recovered',
                    cash.some((r) => r.base === undefined)
                      ? '—'
                      : money(sum(cash, (r) => Math.sign(r.amount) * (r.base ?? 0))),
                  ],
                  [
                    'Interest collected',
                    cash.some((r) => r.fee === undefined)
                      ? '—'
                      : money(sum(cash, (r) => Math.sign(r.amount) * (r.fee ?? 0))),
                  ],
                ]
          }
        />
      )}
      <div className="print-only">
        <Table headers={headers} rows={csvRows} />
      </div>
      <Directory
        items={rows}
        headers={headers}
        onSearch={setQ}
        search={(r) => r.join(' ')}
        row={(r) =>
          r.map((v, i) => {
            if (audit)
              return i === 0 ? new Date(v).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) : v
            if (platform) return i > 2 ? formatMoney(v).replace(/\.00$/, '') : v
            if (i === 1 && v.startsWith('RC-'))
              return (
                <button className="link" onClick={() => open('receipt', v)}>
                  {v}
                </button>
              )
            if (i === 0) return dateLabel(v)
            if ((i === 6 || i >= 8) && v) return formatMoney(v).replace(/\.00$/, '')
            return v
          })
        }
      >
        {!platform && !audit && (
          <Tabs
            value={mode}
            onChange={set}
            options={who === 'All' ? categories : categories.filter((x) => x !== 'Disbursements')}
          />
        )}
      </Directory>
    </>
  )
}

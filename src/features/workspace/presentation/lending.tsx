import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Plus, ArrowUpRight, Layers3 } from 'lucide-react'
import type { Loan, Product, Position } from '../domain/book'
import {
  advance,
  frequencies,
  netCash,
  methods,
  fromPaise,
  interest,
  schedule,
  serial,
  sum,
  toPaise,
} from '../domain/book'
import { cashBalance, requireCash } from '../domain/irrupu'
import { OWNER } from '../domain/book'
import { ProductForm, rateLabel, repaymentNames } from './product-form'
import { plan, settlement } from '../domain/vatti'
import { transition, applyRenewal } from '../application/operations'
import { useDesk } from './context'
import {
  Title,
  Person,
  Directory,
  Status,
  Dialog,
  Facts,
  Summary,
  Table,
  Tabs,
  Pick,
  SelectField,
  TextField,
  copy,
  dateLabel,
  money,
  value,
} from './ui'

const rule = 'Development only. Review all terms before approval.'
const term = (p: Product) =>
  p.count + ' × ' + (p.frequency === 'Custom' ? p.interval + ' ' + copy('Days') : copy(p.frequency))
export function Lending() {
  const { owner, data, path, open, positions } = useDesk()
  const [filter, set] = useState('All')
  if (path === 'schedule') return <Schedule />
  if (path === 'products')
    return (
      <>
        <Title title="Loan products" description="Existing loans keep their original terms.">
          <Button onClick={() => open('product')}>
            <Plus />
            {copy('New product')}
          </Button>
        </Title>
        <div className="products">
          {data.products.map((p) => (
            <section key={p.id} className="panel product">
              <div className="split">
                <i className="icon-box">
                  <Layers3 />
                </i>
                <Status value={p.active ? 'Active' : 'Suspended'} />
              </div>
              <h2>{p.name}</h2>
              <p>
                {p.id} · v{p.version}
              </p>
              <Facts
                items={[
                  ['Repayments', term(p)],
                  [
                    rateLabel(p),
                    fromPaise(p.rate) +
                      '% · ' +
                      copy(p.policy?.basis === 'reducing' ? 'Reducing balance' : 'Flat rate'),
                  ],
                  ['Repayment type', copy(repaymentNames[p.policy?.repayment ?? 'installments'])],
                  ...(p.policy?.upfront
                    ? [['Interest', copy('Deducted upfront')] as [string, string]]
                    : []),
                  [
                    'Active loans',
                    positions.filter(
                      (row) => row.loan.terms.id === p.id && row.loan.issued && row.balance > 0,
                    ).length,
                  ],
                  [
                    'Outstanding',
                    money(
                      sum(positions, (row) =>
                        row.loan.terms.id === p.id && row.loan.issued ? row.balance : 0,
                      ),
                    ),
                  ],
                ]}
              />
              <div className="actions">
                <Button variant="outline" onClick={() => open('product', p.id)}>
                  {copy('Edit product')}
                </Button>
                <Button disabled={!p.active} onClick={() => open('new-loan', p.id)}>
                  {copy('New loan')}
                  <ArrowUpRight />
                </Button>
              </div>
            </section>
          ))}
        </div>
        <p className="fine">{copy(rule)}</p>
      </>
    )
  const issue = path === 'disbursements'
  const loans = positions.filter((p) => !issue || ['Approved', 'Active'].includes(p.loan.stage))
  const options = issue
    ? ['All', 'Approved', 'Disbursed']
    : owner
      ? ['All', 'Draft', 'Approved', 'Active', 'Overdue', 'Closed', 'Cancelled']
      : ['All', 'Active', 'Overdue', 'Closed']
  return (
    <>
      <Title title={issue ? 'Disbursements' : 'Loans'}>
        {owner && (
          <Button onClick={() => open('new-loan')}>
            <Plus />
            {copy('New loan')}
          </Button>
        )}
      </Title>
      <Summary
        items={
          issue
            ? [
                [
                  'Approved',
                  money(sum(loans, (p) => (p.status === 'Approved' ? p.loan.principal : 0))),
                ],
                ['Disbursed', money(sum(loans, (p) => (p.loan.issued ? netCash(p.loan) : 0)))],
              ]
            : [
                [
                  'Active loans',
                  loans.filter((p) => p.loan.stage === 'Active' && p.balance).length,
                ],
                ['Outstanding', money(sum(loans, (p) => (p.loan.issued ? p.balance : 0)))],
                ['Overdue', money(sum(loans, (p) => (p.overdue && p.loan.issued ? p.overdue : 0)))],
              ]
        }
      />
      <Directory
        key={filter}
        items={loans.filter(
          (p) =>
            filter === 'All' ||
            (issue && filter === 'Disbursed' ? p.loan.issued : p.status === filter),
        )}
        search={(p) => [p.loan.id, p.borrower.name, p.loan.terms.name].join(' ')}
        headers={[
          'Customer',
          'Product',
          'Principal',
          issue ? 'Disbursed' : 'Outstanding',
          'Status',
          '',
        ]}
        row={(p) => [
          <Person name={p.borrower.name} sub={p.loan.id} onClick={() => open('loan', p.loan.id)} />,
          p.loan.terms.name,
          money(p.loan.principal),
          p.loan.issued ? (issue ? dateLabel(p.loan.issued) : money(p.balance)) : '—',
          <Status value={issue && p.loan.issued ? 'Disbursed' : p.status} />,
          <Button
            size="sm"
            variant={issue && p.status === 'Approved' ? 'default' : 'outline'}
            onClick={() => open(issue && p.status === 'Approved' ? 'issue' : 'loan', p.loan.id)}
          >
            {copy(issue && p.status === 'Approved' ? 'Disburse' : 'View')}
          </Button>,
        ]}
      >
        <Pick label="Status" options={options} value={filter} onChange={set} />
      </Directory>
    </>
  )
}
function Schedule() {
  const { positions, open, day } = useDesk()
  const [date, setDate] = useState(day)
  const [filter, set] = useState('All')
  const [frequency, select] = useState('All')
  const rows = positions
    .filter(
      (p) =>
        p.loan.stage === 'Active' && (frequency === 'All' || p.loan.terms.frequency === frequency),
    )
    .flatMap((p) => p.rows.map((r) => ({ p, r })))
    .filter(({ r }) => (!date || r.date === date) && (filter === 'All' || r.state === filter))
    .sort((a, b) => a.r.date.localeCompare(b.r.date))
  return (
    <>
      <Title title="Repayment schedule">
        <Button variant="outline" onClick={() => setDate(day)}>
          {copy('Today')}
        </Button>
        <Button onClick={() => setDate('')}>{copy('All dates')}</Button>
      </Title>
      <Summary
        items={[
          ['Installments', rows.length],
          ['Scheduled', money(sum(rows, (x) => x.r.amount))],
          ['Paid', money(sum(rows, (x) => x.r.applied))],
          ['Remaining', money(sum(rows, (x) => x.r.remaining))],
        ]}
      />
      <Directory
        items={rows}
        key={date + filter + frequency}
        headers={['Customer', 'Due date', 'Installment', 'Amount', 'Remaining', 'Status', '']}
        search={(x) => x.p.loan.id + ' ' + x.p.borrower.name}
        row={({ p, r }) => [
          <Person name={p.borrower.name} sub={p.loan.id} onClick={() => open('loan', p.loan.id)} />,
          dateLabel(r.date),
          r.number,
          money(r.amount),
          money(r.remaining),
          <Status value={r.state} />,
          <Button variant="outline" onClick={() => open('loan', p.loan.id)}>
            {copy('View')}
          </Button>,
        ]}
      >
        <input
          aria-label={copy('Due date')}
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
        <Pick
          label="Frequency"
          value={frequency}
          onChange={select}
          options={[['All', copy('All frequencies')], ...frequencies]}
        />
        <Pick
          label="Status"
          options={['All', 'Due today', 'Overdue', 'Paid', 'Partial', 'Grace period', 'Upcoming']}
          value={filter}
          onChange={set}
        />
      </Directory>
    </>
  )
}
function Installments({
  rows,
  preview = false,
}: {
  rows: Array<
    Partial<Position['rows'][number]> &
      Pick<Position['rows'][number], 'number' | 'date' | 'base' | 'fee' | 'amount'>
  >
  preview?: boolean
}) {
  return (
    <Table
      headers={[
        '#',
        'Due date',
        'Principal',
        'Interest',
        'Total',
        ...(preview ? [] : ['Paid', 'Status']),
      ]}
      rows={rows.map((r) => [
        r.number,
        dateLabel(r.date),
        money(r.base),
        money(r.fee),
        money(r.amount),
        ...(preview ? [] : [money(r.applied!), <Status value={r.state!} />]),
      ])}
    />
  )
}
function NewLoan() {
  const { data, day, change, open, popup, remote, company, positions } = useDesk()
  const old = popup?.kind === 'renew' ? positions.find((x) => x.loan.id === popup.id) : undefined
  const products = data.products.filter((p) => p.active && (!old || p.policy))
  const [product, setProduct] = useState(products.find((p) => p.id === popup?.id) ?? products[0])
  const [customer, select] = useState(
    old?.loan.customer ?? data.customers.find((c) => c.id === popup?.id)?.id ?? '',
  )
  const [amount, setAmount] = useState('')
  const [first, setFirst] = useState(advance(day, product?.policy?.offset ?? 1))
  const principal = toPaise(amount)
  const valid =
    !!product && !!first && first >= day && principal >= product.count && principal <= 99999999900
  const payoff =
    old?.loan.terms.policy?.renewal === 'offset'
      ? settlement(old.rows, old.loan.terms.policy, day)
      : 0
  const input = {
    product: product?.id ?? '',
    version: product?.version ?? 0,
    principal,
    first,
    ...(old ? { previous: old.loan.id, customer, payoff } : {}),
  }
  const preview = useQuery({
    queryKey: ['schedule-preview', company.id, input],
    queryFn: () => remote!.preview(company.id, input),
    enabled: !!remote && valid,
    retry: false,
    gcTime: 0,
  })
  if (!product)
    return (
      <Dialog title="New loan">
        <p>{copy('Activate a loan product first.')}</p>
      </Dialog>
    )
  const loan: Loan = {
    id: serial('LN', 1201 + data.loans.length),
    stage: 'Draft',
    terms: { ...product },
    customer,
    principal,
    first,
  }
  let warning = ''
  if (valid && product.policy && !remote) {
    try {
      const sample = plan(product, principal, first)
      loan.installments = sample.rows
      loan.upfront = sample.upfront
      loan.revision = 0
      if (old) {
        loan.previous = old.loan.id
        loan.payoff = payoff
      }
      if (netCash(loan) <= 0) warning = 'Deduction must be less than principal'
    } catch (e) {
      warning = e instanceof Error ? e.message : 'Check product rules'
    }
  }
  const upfront = preview.data?.upfront ?? loan.upfront ?? 0
  const offset = preview.data?.payoff ?? payoff
  const rows = remote ? preview.data?.rows : valid && !warning ? schedule(loan, 0, day) : undefined
  const charge = preview.data?.interest ?? interest(loan)
  return (
    <Dialog
      wide
      title={old ? 'Renew loan' : 'New loan'}
      submit="Save draft"
      disabled={!valid || !customer || !rows || offset !== payoff}
      onSave={() => {
        if (
          change('Draft created', loan.id, (b) => b.loans.unshift(loan), {
            op: 'draft',
            customer,
            ...input,
          })
        )
          open('loan', loan.id)
      }}
    >
      <div className="fields">
        <SelectField
          label="Customer"
          disabled={!!old}
          value={customer}
          onChange={(e) => select(e.target.value)}
          options={[
            ['', copy('Select customer')],
            ...data.customers.map((c) => [c.id, c.name + ' · ' + c.id] as [string, string]),
          ]}
        />
        <SelectField
          label="Product"
          value={product.id}
          onChange={(e) => {
            const next = products.find((p) => p.id === e.target.value)
            setProduct(next)
            setFirst(advance(day, next?.policy?.offset ?? 1))
          }}
          options={products.map((p) => [p.id, p.name + ' · v' + p.version])}
        />
        <TextField
          label="Principal (₹)"
          inputMode="decimal"
          value={amount}
          placeholder="25,000"
          onChange={(e) => setAmount(e.target.value.replaceAll(',', ''))}
        />
        <TextField
          label={
            product.policy?.monthDay || product.policy?.weekday
              ? 'First eligible date'
              : 'First due date'
          }
          type="date"
          min={day}
          value={first}
          onChange={(e) => setFirst(e.target.value)}
        />
      </div>
      <p>
        {term(product)} · {fromPaise(product.rate)}% · {copy(rateLabel(product))} ·{' '}
        {copy(repaymentNames[product.policy?.repayment ?? 'installments'])}
      </p>
      <p className="demo-note">{copy(rule)}</p>
      {valid && !rows ? (
        <p role="status">{copy(warning || preview.error?.message || 'Loading')}</p>
      ) : valid && rows ? (
        <>
          <Summary
            items={[
              ['Principal', money(principal)],
              ['Interest', money(charge)],
              ['Deducted upfront', money(upfront)],
              ['Previous settlement', money(offset)],
              ['Net disbursement', money(principal - upfront - offset)],
              ['Total repayable', money(principal + charge)],
            ]}
          />
          {old && (
            <p>
              {copy('Renewal')} · {old.loan.id} ·{' '}
              {copy(offset ? 'Deduct previous settlement' : 'Keep both loans open')}
            </p>
          )}
          {offset !== payoff && <p role="alert">{copy('Check amount and date')}</p>}
          <h3>{copy('Schedule preview')}</h3>
          <Installments rows={rows} preview />
        </>
      ) : (
        amount && <p role="alert">{copy('Check amount and date')}</p>
      )}
    </Dialog>
  )
}
function Detail({ p }: { p: Position }) {
  const { data, owner, open } = useDesk()
  const [tab, set] = useState('Schedule')
  const l = p.loan
  return (
    <Dialog title={l.id + ' · ' + p.borrower.name} wide>
      <div className="split">
        <Status value={p.status} />
        <div className="actions">
          {owner && ['Draft', 'Approved'].includes(l.stage) && (
            <>
              <Button variant="outline" onClick={() => open('cancel-loan', l.id)}>
                {copy('Cancel loan')}
              </Button>
              <Button onClick={() => open(l.stage === 'Draft' ? 'approve' : 'issue', l.id)}>
                {copy(l.stage === 'Draft' ? 'Approve' : 'Disburse')}
              </Button>
            </>
          )}
          {owner &&
            l.stage === 'Active' &&
            p.balance > 0 &&
            l.terms.policy &&
            l.terms.policy.renewal !== 'disabled' && (
              <Button variant="outline" onClick={() => open('renew', l.id)}>
                {copy('Renew loan')}
              </Button>
            )}
          {l.stage === 'Active' && p.balance > 0 && (
            <Button onClick={() => open('collect', l.id)}>{copy('Collect payment')}</Button>
          )}
        </div>
      </div>
      <Facts
        items={[
          ['Product', l.terms.name + ' · v' + l.terms.version],
          ['Repayments', term(l.terms)],
          ['Principal', money(l.principal)],
          [
            'Interest',
            money(interest(l)) + ' · ' + fromPaise(l.terms.rate) + '% ' + copy(rateLabel(l.terms)),
          ],
          ['Principal outstanding', money(p.principalLeft)],
          ['Interest outstanding', money(p.interestLeft)],
          ['Deducted upfront', money(l.upfront ?? 0)],
          ['Net disbursement', money(netCash(l))],
          ...(l.previous
            ? [['Renewal', l.previous + ' · ' + money(l.payoff ?? 0)] as [string, string]]
            : []),
          ['Total repayable', money(l.principal + interest(l))],
          ['Outstanding', l.issued ? money(p.balance) : '—'],
          [
            'Disbursed',
            l.issued ? [dateLabel(l.issued), l.method, l.ref].filter(Boolean).join(' · ') : '—',
          ],
          ['Next due date', dateLabel(p.next?.date ?? '')],
        ]}
      />
      {!!l.visits?.length && (
        <Table
          headers={['Date', 'Reason', 'Follow-up', 'Extended']}
          rows={l.visits.map((v) => [
            dateLabel(v.date),
            v.reason,
            v.followUp ? dateLabel(v.followUp) : '—',
            v.extended ? '✓' : '—',
          ])}
        />
      )}
      <Tabs value={tab} onChange={set} options={['Schedule', 'Payments']} />
      {tab === 'Schedule' ? (
        <Installments rows={p.rows} preview={!l.issued} />
      ) : (
        <Table
          headers={['Receipt', 'Date', 'Amount', 'Status']}
          rows={data.payments
            .filter((x) => x.loan === l.id)
            .map((x) => [
              <button className="link" onClick={() => open('receipt', x.id)}>
                {x.id}
              </button>,
              dateLabel(x.date),
              money(x.amount),
              <Status value={x.status} />,
            ])}
        />
      )}
    </Dialog>
  )
}
export function LoanForms() {
  const { popup, positions, day, open, owner, change, data } = useDesk()
  const [method, setMethod] = useState('Cash')
  const { kind, id } = popup!
  if (kind === 'product' && owner) return <ProductForm />
  if ((kind === 'new-loan' || kind === 'renew') && owner) return <NewLoan />
  const p = positions.find((p) => p.loan.id === id)
  if (!p) return null
  if (kind === 'loan') return <Detail p={p} />
  if (!owner || !['approve', 'issue', 'cancel-loan'].includes(kind)) return null
  const issue = kind === 'issue'
  const cashIssue = issue && method === 'Cash'
  const short =
    cashIssue && data.availableCash !== undefined && data.availableCash < netCash(p.loan)
  const target = issue ? 'Active' : kind === 'approve' ? 'Approved' : 'Cancelled'
  return (
    <Dialog
      title={issue ? 'Disburse loan' : kind === 'approve' ? 'Approve loan' : 'Cancel loan'}
      submit="Confirm"
      disabled={short}
      onSave={(f) => {
        if (p.loan.first < day && target !== 'Cancelled')
          throw new Error('First due date has passed. Cancel and recreate the draft.')
        if (
          change(
            issue ? 'Loan disbursed' : target,
            p.loan.id,
            (b) => {
              if (cashIssue) requireCash(cashBalance(b, OWNER), netCash(p.loan), true)
              if (issue)
                applyRenewal(
                  b,
                  b.loans.find((l) => l.id === id)!,
                  day,
                )
              transition(
                b.loans.find((x) => x.id === id)!,
                target,
                day,
                value(f, 'method'),
                value(f, 'ref'),
              )
            },
            issue
              ? {
                  op: 'issue',
                  id: p.loan.id,
                  method: value(f, 'method'),
                  reference: value(f, 'ref'),
                }
              : { op: kind === 'approve' ? 'approve' : 'cancel', id: p.loan.id },
          )
        )
          open('loan', id)
      }}
    >
      <Facts
        items={[
          ['Customer', p.borrower.name],
          ['Principal', money(p.loan.principal)],
          ['First due date', dateLabel(p.rows[0]!.date)],
          ['Deducted upfront', money(p.loan.upfront ?? 0)],
          ['Previous settlement', money(p.loan.payoff ?? 0)],
          ['Net disbursement', money(netCash(p.loan))],
          ['Total repayable', money(p.balance)],
        ]}
      />
      {issue && (
        <>
          <SelectField
            label="Method"
            name="method"
            options={[...methods]}
            value={method}
            onChange={(e) => setMethod(e.target.value)}
          />
          {cashIssue && data.availableCash !== undefined && (
            <Facts
              items={[
                ['Company cash', money(data.availableCash)],
                ['After disbursement', money(data.availableCash - netCash(p.loan))],
              ]}
            />
          )}
          {short && (
            <p className="error" role="alert">
              {copy('Insufficient company cash')} · {copy('Irrupu')} → {copy('Add cash')}
            </p>
          )}
          <TextField label="Reference" name="ref" />
          <p className="demo-note">{copy('Simulation only. No money is transferred.')}</p>
        </>
      )}
    </Dialog>
  )
}

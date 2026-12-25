import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Printer, HandCoins } from 'lucide-react'
import { fromPaise, methods, sum, toPaise } from '../domain/book'
import type { Position, Payment } from '../domain/book'
import { correct, postPayment } from '../application/operations'
import { useDesk } from './context'
import {
  Person,
  Status,
  Title,
  Directory,
  Table,
  Dialog,
  TextField,
  SelectField,
  Tabs,
  Summary,
  Facts,
  copy,
  dateLabel,
  money,
  required,
  value,
} from './ui'

export function Collections() {
  const { path, positions, open, person, day } = useDesk()
  const [filter, set] = useState('Due now')
  if (path === 'payments' || path === 'corrections')
    return <Payments corrections={path === 'corrections'} />
  const overdue = path === 'overdue'
  const active = positions.filter((p) => p.loan.stage === 'Active' && p.balance)
  const loans = active
    .filter((p) =>
      overdue
        ? p.overdue
        : filter === 'Due now'
          ? p.due
          : filter === 'Today'
            ? p.rows.some((r) => r.date === day && r.remaining)
            : true,
    )
    .sort((a, b) => a.next!.date.localeCompare(b.next!.date))
  return (
    <>
      <Title title={overdue ? 'Overdue' : 'Collections'} description={dateLabel(day)}>
        {!overdue && <Tabs value={filter} onChange={set} options={['Due now', 'Today', 'All']} />}
      </Title>
      <Summary
        items={[
          ['Loans', loans.length],
          ['Due now', money(sum(loans, (p) => p.due))],
          ['Overdue', money(sum(loans, (p) => p.overdue))],
        ]}
      />
      <Directory
        key={filter}
        items={loans}
        headers={['Customer', 'Due date', 'Collector', 'Due now', 'Outstanding', 'Status', '']}
        search={(p) =>
          p.borrower.name + ' ' + p.borrower.phone + ' ' + p.loan.id + ' ' + p.borrower.area
        }
        row={(p) => [
          <Person
            name={p.borrower.name}
            sub={p.loan.id + ' · ' + p.borrower.area}
            onClick={() => open('loan', p.loan.id)}
          />,
          dateLabel(p.next!.date),
          person(p.borrower.agent),
          <b>{money(p.due)}</b>,
          money(p.balance),
          <Status value={p.next!.state} />,
          <Button size="sm" onClick={() => open('collect', p.loan.id)}>
            <HandCoins />
            {copy('Collect')}
          </Button>,
        ]}
      />
    </>
  )
}
function Payments({ corrections }: { corrections: boolean }) {
  const { data, positions, open, person, collector, agent } = useDesk()
  const [filter, set] = useState(corrections ? 'Requested' : 'All')
  const rows = data.payments.filter(
    (x) =>
      (!collector || x.agent === agent) &&
      (!corrections || x.status !== 'Posted') &&
      (filter === 'All' || (corrections ? x.status : x.method) === filter),
  )
  const borrower = (p: Payment) => positions.find((v) => v.loan.id === p.loan)!.borrower
  return (
    <>
      <Title title={corrections ? 'Corrections' : 'Payments & receipts'} />
      <Directory
        items={rows}
        key={filter}
        search={(p) => [p.id, p.loan, borrower(p).name, p.reference, person(p.agent)].join(' ')}
        headers={['Receipt', 'Customer', 'Date', 'Method', 'Amount', 'Status', '']}
        row={(p) => [
          <button className="link" onClick={() => open('receipt', p.id)}>
            {p.id}
          </button>,
          <Person name={borrower(p).name} sub={p.loan} />,
          dateLabel(p.date),
          copy(p.method),
          <b>{money(p.amount)}</b>,
          <Status value={p.status} />,
          <Button size="sm" variant="outline" onClick={() => open('receipt', p.id)}>
            {copy(corrections ? 'Review' : 'View')}
          </Button>,
        ]}
      >
        <Tabs
          options={corrections ? ['Requested', 'Reversed', 'Declined', 'All'] : ['All', ...methods]}
          value={filter}
          onChange={set}
        />
      </Directory>
    </>
  )
}
function Collect({ p }: { p: Position }) {
  const { day, role, open, change } = useDesk()
  const [amount, set] = useState(fromPaise(p.due || p.next!.remaining))
  const [method, choose] = useState<string>('Cash')
  const [review, show] = useState(false)
  const [date, when] = useState(day)
  const [reference, ref] = useState('')
  const [note, edit] = useState('')
  const amountPaid = toPaise(amount)
  const valid = amountPaid > 0 && amountPaid <= p.balance
  let left = amountPaid
  const allocations = p.rows
    .filter((r) => r.remaining)
    .map((r) => {
      const allocated = Math.min(left, r.remaining)
      left -= allocated
      return { ...r, allocated }
    })
    .filter((r) => r.allocated > 0)
  return (
    <Dialog
      title={review ? 'Confirm payment' : 'Record payment'}
      submit={review ? 'Confirm payment' : 'Review payment'}
      disabled={!valid}
      onSave={() => {
        if (!review) {
          show(true)
          return
        }
        let receipt = ''
        if (
          change(
            'Payment recorded',
            p.loan.id + ' · ' + money(amountPaid),
            (book) => {
              const loan = book.loans.find((l) => l.id === p.loan.id)!
              receipt = postPayment(
                book,
                loan,
                role,
                { amount: amountPaid, date, method, reference, note },
                day,
              ).id
            },
            {
              op: 'collect',
              id: p.loan.id,
              amount: amountPaid,
              date,
              method,
              reference,
              note,
              expected: p.balance,
            },
          )
        )
          open('receipt', receipt)
      }}
    >
      <Person name={p.borrower.name} sub={p.loan.id + ' · ' + p.borrower.phone} />
      {review ? (
        <>
          <Facts
            items={[
              ['Amount', money(amountPaid)],
              ['Method', copy(method)],
              ['Payment date', dateLabel(date)],
              ['New balance', money(p.balance - amountPaid)],
              ['Reference', reference],
              ['Note', note],
            ]}
          />
          <Table
            headers={['Installment', 'Due date', 'Applied']}
            rows={allocations.map((r) => [r.number, dateLabel(r.date), money(r.allocated)])}
          />
          <p className="demo-note">
            {copy('Demo only · Oldest installments first. No real transfer.')}
          </p>
          <Button type="button" variant="outline" onClick={() => show(false)}>
            {copy('Edit payment')}
          </Button>
        </>
      ) : (
        <>
          <Facts
            items={[
              ['Due now', money(p.due)],
              ['Outstanding', money(p.balance)],
            ]}
          />
          <TextField
            label="Amount (₹)"
            inputMode="decimal"
            value={amount}
            onChange={(e) => set(e.target.value.replaceAll(',', ''))}
          />
          {!valid && (
            <p className="error" role="alert">
              {copy('Enter an amount within the outstanding balance.')}
            </p>
          )}
          <div className="fields">
            <TextField
              label="Payment date"
              type="date"
              min={p.loan.issued}
              max={day}
              value={date}
              onChange={(e) => when(e.target.value)}
            />
            <SelectField
              label="Method"
              value={method}
              onChange={(e) => choose(e.target.value)}
              options={[...methods]}
            />
          </div>
          <TextField
            label="Reference"
            required={method !== 'Cash'}
            value={reference}
            onChange={(e) => ref(e.target.value)}
          />
          <TextField
            label="Note"
            required={false}
            value={note}
            onChange={(e) => edit(e.target.value)}
          />
        </>
      )}
    </Dialog>
  )
}
export function CollectionForms() {
  const { popup, positions, data, day, company, role, owner, agent, person, change, open, remote } =
    useDesk()
  const { kind, id } = popup!
  if (kind === 'collect') {
    const p = positions.find((p) => p.loan.id === id)
    return p?.balance && p.loan.issued ? <Collect p={p} /> : null
  }
  const pay = data.payments.find((p) => p.id === id)
  if (!pay) return null
  const loan = positions.find((p) => p.loan.id === pay.loan)!
  if (kind === 'receipt')
    return (
      <Dialog title="Payment receipt">
        <div className="print-receipt">
          <div className="split">
            <h2>{company.name}</h2>
            <Status value={pay.status} />
          </div>
          <p>
            {data.settings.branch} · {data.settings.phone}
          </p>
          <div className="receipt-sum">
            {money(pay.amount)}
            <small>
              {copy(remote ? 'Development receipt' : 'Demo receipt')} · {pay.id}
            </small>
          </div>
          <Facts
            items={[
              ['Customer', loan.borrower.name],
              ['Loan ID', pay.loan],
              ['Payment date', dateLabel(pay.date)],
              ['Method', copy(pay.method)],
              ['Collected by', pay.collectorName ?? person(pay.agent)],
              ['Balance at issue', money(pay.balance)],
              ['Reference', pay.reference],
              ['Note', pay.note],
            ]}
          />
          <p>{data.settings.receipt}</p>
          {pay.reason && (
            <p>
              <b>{copy('Reason')} · </b>
              {pay.reason}
            </p>
          )}
        </div>
        <div className="actions">
          <Button onClick={() => window.print()}>
            <Printer />
            {copy('Print receipt')}
          </Button>
          {pay.status === 'Posted' && (owner || agent === pay.agent) && (
            <Button variant="outline" onClick={() => open('request', pay.id)}>
              {copy('Request correction')}
            </Button>
          )}
          {owner && pay.status === 'Requested' && (
            <>
              <Button variant="destructive" onClick={() => open('reverse', pay.id)}>
                {copy('Approve reversal')}
              </Button>
              <Button variant="outline" onClick={() => open('decline', pay.id)}>
                {copy('Decline')}
              </Button>
            </>
          )}
        </div>
      </Dialog>
    )
  if (!['request', 'reverse', 'decline'].includes(kind)) return null
  const status = kind === 'request' ? 'Requested' : kind === 'reverse' ? 'Reversed' : 'Declined'
  return (
    <Dialog
      title={
        kind === 'request'
          ? 'Request correction'
          : kind === 'reverse'
            ? 'Approve reversal'
            : 'Decline'
      }
      submit="Confirm"
      onSave={(f) => {
        const reason = kind === 'request' ? required(f, 'reason') : value(f, 'reason')
        if (
          change(
            status,
            pay.id + ' · ' + loan.loan.id,
            (book) => correct(book, role, pay.id, status, reason, day),
            kind === 'request'
              ? { op: 'request', id: pay.id, reason }
              : { op: kind === 'reverse' ? 'reverse' : 'decline', id: pay.id },
          )
        )
          open('receipt', pay.id)
      }}
    >
      <Person name={loan.borrower.name} sub={pay.id + ' · ' + money(pay.amount)} />
      {kind === 'request' ? <TextField label="Reason" name="reason" /> : <p>{pay.reason}</p>}
      {kind === 'reverse' && (
        <p>
          {copy('New balance')} · {money(loan.balance + pay.amount)}
        </p>
      )}
    </Dialog>
  )
}

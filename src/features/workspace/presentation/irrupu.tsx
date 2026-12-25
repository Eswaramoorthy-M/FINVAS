import { useState } from 'react'
import { Banknote, Landmark, Smartphone, Plus, Wallet, ArrowUpRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { methods, OWNER, sum, toPaise } from '../domain/book'
import {
  categories,
  cashBalance,
  companyRotation,
  checkExpense,
  irrupu,
  receiptIntake,
  requireCash,
} from '../domain/irrupu'
import type { CashInput, CashReview, ExpenseInput, PaymentMethod } from '../domain/irrupu'
import { postCash, postExpense, reviewCash } from '../application/operations'
import { useDesk } from './context'
import {
  Title,
  Panel,
  Dialog,
  Directory,
  Facts,
  Pick,
  TextField,
  SelectField,
  Status,
  Table,
  copy,
  dateLabel,
  money,
  required,
} from './ui'

const icons = { Cash: Banknote, 'Bank transfer': Landmark, UPI: Smartphone }
const actionLabels = {
  accept_cash: 'Confirm receipt',
  decline_cash: 'Decline',
  reverse_cash: 'Reverse deposit',
  reverse_expense: 'Reverse expense',
}
const movementNames = {
  Opening: 'Opening cash',
  Deposit: 'Cash deposit',
  Handover: 'Cash handover',
}

export function Irrupu() {
  const { data, day, owner, agent, person, open, go } = useDesk()
  const [start, from] = useState(day),
    [end, to] = useState(day)
  const [who, staff] = useState(owner ? 'All' : agent)
  const [tab, selectTab] = useState('Expenses')
  const intake = data.intake ?? receiptIntake(data.payments)
  const totals = irrupu(intake, data.expenses, start, end, who)
  const pending = data.movements.filter((m) => m.status === 'Pending')
  const available = data.availableCash ?? 0
  const member = owner && who !== 'All' && who !== OWNER
  const balance = member ? cashBalance(data, who) : available
  const reserved = pending.filter((m) => !member || m.agent === who)
  const movements = data.movements.filter(
    (m) =>
      (who === 'All' || who === m.agent) &&
      ((start <= m.date && m.date <= end) ||
        (m.reviewedOn && start <= m.reviewedOn && m.reviewedOn <= end)),
  )
  const rotation = owner && !member ? companyRotation(data, start, end) : null
  const name = (m: { agent: string; staffName?: string }) => m.staffName ?? person(m.agent)
  const addCash = owner ? 'Add cash' : 'Hand over cash'
  const ready = data.availableCash !== undefined
  return (
    <>
      <Title title="Irrupu" description={dateLabel(day)}>
        <Button variant="outline" disabled={!ready} onClick={() => open('expense')}>
          <Plus size={17} />
          {copy('Add expense')}
        </Button>
        <Button disabled={!ready || (!owner && available <= 0)} onClick={() => open('cash_entry')}>
          {owner ? <Plus /> : <ArrowUpRight />}
          {copy(addCash)}
        </Button>
      </Title>
      {!ready && <p role="alert">{copy('Irrupu requires the database update')}</p>}
      <section className="cash-banner">
        <div>
          <span>
            <Wallet size={19} />
            {copy(owner ? 'Company cash' : 'Cash in hand')}
          </span>
          <strong>{ready ? money(available) : '—'}</strong>
          <small>
            {copy(owner ? 'Available for cash loans' : 'Available after expenses and handovers')}
          </small>
        </div>
        <div>
          <span>{copy('Pending handovers')}</span>
          <strong>{money(sum(pending, (m) => m.amount))}</strong>
          <small>{copy('Awaiting confirmation')}</small>
        </div>
        {owner && (
          <div>
            <span>{copy('Cash with collectors')}</span>
            <strong>
              {money(
                sum(
                  data.staff.filter((s) => !s.invited),
                  (s) => cashBalance(data, s.id),
                ),
              )}
            </strong>
            <small>{copy('Excludes pending handovers')}</small>
          </div>
        )}
      </section>
      {pending.length > 0 && (
        <Panel title="Pending handovers" extra="cash-review">
          <Table
            headers={['Staff', 'Date', 'Reference', 'Amount', '']}
            rows={pending.map((m) => [
              name(m),
              dateLabel(m.date),
              m.reference,
              <b>{money(m.amount)}</b>,
              owner ? (
                <div className="actions">
                  <Button size="sm" variant="outline" onClick={() => open('decline_cash', m.id)}>
                    {copy('Decline')}
                  </Button>
                  <Button size="sm" onClick={() => open('accept_cash', m.id)}>
                    {copy('Confirm receipt')}
                  </Button>
                </div>
              ) : (
                <Status value={m.status} />
              ),
            ])}
          />
        </Panel>
      )}
      <div className="cash-period">
        <h2>{copy('Payment breakdown')}</h2>
        <div className="filters">
          {owner && (
            <Pick
              label="Staff"
              value={who}
              onChange={staff}
              options={[
                ['All', copy('All staff')],
                [OWNER, copy('Company')],
                ...data.staff
                  .filter((s) => !s.invited)
                  .map((s) => [s.id, s.name] as [string, string]),
              ]}
            />
          )}
          <label>
            {copy('From')}
            <input
              type="date"
              required
              value={start}
              max={end}
              onChange={(e) => from(e.target.value)}
            />
          </label>
          <label>
            {copy('To')}
            <input
              type="date"
              required
              value={end}
              min={start}
              max={day}
              onChange={(e) => to(e.target.value)}
            />
          </label>
          <button
            className="link"
            onClick={() => {
              from(day)
              to(day)
            }}
          >
            {copy('Today')}
          </button>
        </div>
      </div>
      {member && (
        <p>
          {person(who)} · {copy('Cash in hand')} <b>{money(balance)}</b> · {copy('Pending')}{' '}
          {money(sum(reserved, (m) => m.amount))}
        </p>
      )}
      {!start || !end || start > end || end > day ? (
        <p role="alert">{copy('Check the date range')}</p>
      ) : (
        <>
          <div className="cash-channels">
            {totals.channels.map((c) => {
              const Icon = icons[c.method]
              return (
                <section className="panel" key={c.method}>
                  <h3>
                    <Icon size={18} />
                    {copy(c.method)}
                  </h3>
                  <strong>{money(c.net)}</strong>
                  <dl>
                    {['Collected', 'Reversals', 'Expenses'].map((k, i) => (
                      <div key={k}>
                        <dt>{copy(k)}</dt>
                        <dd>{money([c.collected, c.reversed, c.spent][i]!)}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              )
            })}
          </div>
          <div className="cash-total">
            <span>
              {copy('Net collections')} <b>{money(totals.collected - totals.reversed)}</b>
            </span>
            <span>
              {copy('Expenses')} <b>{money(totals.spent)}</b>
            </span>
            <span>
              {copy('After expenses')} <b>{money(totals.net)}</b>
            </span>
          </div>
          <p>{copy('Period totals exclude deposits, handovers and disbursements.')}</p>
          {rotation && (
            <Panel
              title="Company cash flow"
              extra="cash-review"
              tools={
                <button className="link" onClick={() => go('disbursements')}>
                  {copy('Disbursements')} ↗
                </button>
              }
            >
              <Facts
                items={[
                  ['Opening cash and deposits', money(rotation.deposits)],
                  ['Confirmed handovers', money(rotation.transfers)],
                  ['Direct cash after expenses', money(rotation.direct)],
                  ['Cash disbursed', money(rotation.disbursed)],
                  ['Net change', money(rotation.change)],
                ]}
              />
            </Panel>
          )}
          <div className="cash-period">
            <div className="segments">
              {['Expenses', 'Cash movements'].map((label) => (
                <button key={label} aria-pressed={tab === label} onClick={() => selectTab(label)}>
                  {copy(label)}
                </button>
              ))}
            </div>
            <button className="link" onClick={() => go('payments')}>
              {copy('Payments & receipts')} ↗
            </button>
          </div>
          {tab === 'Expenses' ? (
            <Directory
              key={'ex' + start + end + who}
              items={totals.entries}
              headers={['Category', 'Date', 'Staff', 'Method', 'Amount', 'Status', '']}
              search={(e) =>
                [copy(e.category), name(e), e.id, e.note, copy(e.method), e.reference].join(' ')
              }
              row={(e) => [
                <div>
                  <b>{copy(e.category)}</b>
                  <p>{e.note}</p>
                  <small>{[e.id, e.reference].filter(Boolean).join(' · ')}</small>
                </div>,
                dateLabel(e.date),
                name(e),
                copy(e.method),
                <b>{money(e.amount)}</b>,
                <div>
                  <Status value={e.reversedOn ? 'Reversed' : 'Posted'} />
                  {e.reversedOn && (
                    <p>
                      {dateLabel(e.reversedOn)} · {e.reason}
                    </p>
                  )}
                </div>,
                owner && !e.reversedOn ? (
                  <Button size="sm" variant="outline" onClick={() => open('reverse_expense', e.id)}>
                    {copy('Reverse expense')}
                  </Button>
                ) : null,
              ]}
            />
          ) : (
            <Directory
              key={'ch' + start + end + who}
              items={movements}
              headers={['Activity', 'Date', 'Staff', 'Reference', 'Amount', 'Status', '']}
              search={(m) =>
                [name(m), m.id, m.reference, copy(movementNames[m.kind]), copy(m.status)].join(' ')
              }
              row={(m) => [
                <div>
                  <b>{copy(movementNames[m.kind])}</b>
                  <p>{m.id}</p>
                </div>,
                dateLabel(m.date),
                name(m),
                m.reference,
                <b>{money(m.amount)}</b>,
                <div>
                  <Status value={m.status} />
                  {m.reviewedOn && (
                    <p>
                      {dateLabel(m.reviewedOn)} {m.reason}
                    </p>
                  )}
                </div>,
                owner && m.status === 'Posted' ? (
                  <Button size="sm" variant="outline" onClick={() => open('reverse_cash', m.id)}>
                    {copy('Reverse deposit')}
                  </Button>
                ) : null,
              ]}
            />
          )}
        </>
      )}
    </>
  )
}

export function IrrupuForms() {
  const { popup, data, day, owner, role, actor, person, change } = useDesk()
  const { kind, id } = popup!
  const [method, payBy] = useState<PaymentMethod>('Cash')
  const [category, choose] = useState<ExpenseInput['category']>('Fuel')
  const [funding, source] = useState<CashInput['kind']>(owner ? 'Deposit' : 'Handover')
  const [amount, setAmount] = useState('')
  const [note, describe] = useState('')
  const [reference, ref] = useState('')
  const [review, confirm] = useState(false)
  const available = data.availableCash
  if (available === undefined) return null
  if (owner && Object.hasOwn(actionLabels, kind)) {
    const op = kind as CashReview
    const row = (op === 'reverse_expense' ? data.expenses : data.movements).find((x) => x.id === id)
    if (!row) return null
    const accept = op === 'accept_cash'
    return (
      <Dialog
        title={actionLabels[op]}
        submit="Confirm"
        onSave={(f) => {
          const reason = accept ? '' : required(f, 'reason')
          change(actionLabels[op], row.id, (b) => reviewCash(b, role, op, row.id, reason, day), {
            op,
            id: row.id,
            reason,
            date: day,
          })
        }}
      >
        <Facts
          items={[
            ['Staff', row.staffName ?? person(row.agent)],
            ['Date', dateLabel(row.date)],
            ['Reference', row.reference || row.id],
            ['Method', 'method' in row ? copy(row.method) : copy('Cash')],
            ['Amount', money(row.amount)],
            ['Note', 'note' in row ? row.note : row.id],
          ]}
        />
        {accept ? (
          <p>{copy('Confirm only after receiving the physical cash.')}</p>
        ) : (
          <TextField label="Reason" name="reason" />
        )}
      </Dialog>
    )
  }
  if (kind !== 'expense' && kind !== 'cash_entry') return null
  const expense = kind === 'expense'
  const amountPaid = toPaise(amount)
  const title = expense ? 'Add expense' : owner ? 'Add cash' : 'Hand over cash'
  const cash = method === 'Cash'
  const credit = owner && !expense
  const input = { amount: amountPaid, date: day, reference: reference.trim() }
  const expenseInput = { ...input, category, method, note: note.trim() }
  const movement = { ...input, kind: funding }
  const openingAllowed = !data.movements.some((m) => m.kind === 'Opening' && m.status === 'Posted')
  return (
    <Dialog
      title={review ? 'Review' : title}
      submit={review ? 'Confirm' : 'Review'}
      onSave={() => {
        if (expense) checkExpense(expenseInput, day)
        if (!amountPaid || (!expense && !input.reference)) throw new Error('Check amount and date')
        if (cash && !credit) requireCash(available, amountPaid, false)
        if (!review) {
          confirm(true)
          return
        }
        if (expense)
          change('Expense recorded', category, (b) => postExpense(b, role, expenseInput, day), {
            op: 'expense',
            ...expenseInput,
          })
        else
          change(
            owner ? 'Cash added' : 'Cash submitted',
            funding,
            (b) => postCash(b, role, movement, day),
            { op: 'cash_entry', ...movement },
          )
      }}
    >
      <Facts
        items={[
          ['Staff', actor],
          ['Date', dateLabel(day)],
          ...(cash
            ? [[owner ? 'Company cash' : 'Cash in hand', money(available)] as [string, string]]
            : []),
        ]}
      />
      {review ? (
        <>
          <Facts
            items={[
              [
                expense ? 'Category' : 'Activity',
                copy(expense ? category : movementNames[funding]),
              ],
              ['Method', copy(method)],
              ['Amount', money(amountPaid)],
              ['Reference', input.reference],
              ...(expense ? [['Note', note] as [string, string]] : []),
              ...(cash
                ? [
                    ['New balance', money(available + (credit ? amountPaid : -amountPaid))] as [
                      string,
                      string,
                    ],
                  ]
                : []),
            ]}
          />
          <Button type="button" variant="outline" onClick={() => confirm(false)}>
            {copy('Edit')}
          </Button>
        </>
      ) : (
        <>
          {expense ? (
            <div className="fields">
              <SelectField
                label="Category"
                value={category}
                onChange={(e) => choose(e.target.value as ExpenseInput['category'])}
                options={[...categories]}
              />
              <SelectField
                label="Method"
                value={method}
                onChange={(e) => payBy(e.target.value as PaymentMethod)}
                options={[...methods]}
              />
            </div>
          ) : (
            owner && (
              <SelectField
                label="Activity"
                value={funding}
                onChange={(e) => source(e.target.value as CashInput['kind'])}
                options={
                  openingAllowed
                    ? [
                        ['Deposit', copy('Cash deposit')],
                        ['Opening', copy('Opening cash')],
                      ]
                    : [['Deposit', copy('Cash deposit')]]
                }
              />
            )
          )}
          <TextField
            label="Amount (₹)"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replaceAll(',', ''))}
          />
          {expense && (
            <TextField label="Note" value={note} onChange={(e) => describe(e.target.value)} />
          )}
          <TextField
            label="Reference"
            required={!expense || !cash}
            value={reference}
            onChange={(e) => ref(e.target.value)}
          />
        </>
      )}
      {!expense && (
        <p>
          {copy(
            owner
              ? 'Use only for external cash. Confirm collector handovers separately.'
              : 'Submitted cash is reserved until the tenant admin confirms or declines it.',
          )}
        </p>
      )}
    </Dialog>
  )
}

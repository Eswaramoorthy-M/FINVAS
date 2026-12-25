import { useState } from 'react'
import { CalendarDays, HandCoins, SlidersHorizontal } from 'lucide-react'
import { frequencies, fromPaise, serial, toPaise } from '../domain/book'
import type { Product, Frequency } from '../domain/book'
import { checkPolicy, defaults } from '../domain/vatti'
import type { Policy } from '../domain/vatti'
import { useDesk } from './context'
import { copy, Dialog, TextField, SelectField, required, value } from './ui'

const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
export const repaymentNames = {
  installments: 'Principal in installments',
  interest_only: 'Interest only · principal at maturity',
  flexible: 'Flexible principal',
}
export const rateLabel = (p: Product) =>
  p.policy?.ratePeriod === 'cycle' ? cycle(p.frequency) : 'Full term'
function cycle(f: Frequency) {
  return { Daily: 'Per day', Weekly: 'Per week', Monthly: 'Per month', Custom: 'Per installment' }[
    f
  ]
}
export function ProductForm() {
  const { popup, data, change } = useDesk()
  const product = data.products.find((x) => x.id === popup!.id)
  const [freq, setFreq] = useState<Frequency>(product?.frequency ?? 'Daily')
  const [p, set] = useState<Policy>(product?.policy ?? defaults)
  const [holiday, setHoliday] = useState('')
  function patch(update: Partial<Policy>) {
    const next = { ...p, ...update }
    if (next.basis === 'reducing') next.ratePeriod = 'cycle'
    if (next.basis === 'reducing' || next.repayment !== 'installments') next.upfront = false
    if (next.upfront && next.settlement === 'due_only') next.settlement = 'full'
    if (next.repayment === 'flexible') next.partial = true
    if (next.settlement === 'disabled' && next.renewal === 'offset') next.renewal = 'disabled'
    set(next)
  }
  function choice(key: keyof Policy, label: string, opts: Record<string, string>) {
    return (
      <SelectField
        label={label}
        value={String(p[key])}
        options={Object.entries(opts).map(([k, v]) => [k, copy(v)])}
        onChange={(e) => patch({ [key]: e.target.value })}
      />
    )
  }
  function toggle(
    key: 'upfront' | 'partial' | 'manualSplit' | 'advance',
    label: string,
    disabled = false,
  ) {
    return (
      <label className="rule-check">
        <input
          type="checkbox"
          checked={p[key]}
          disabled={disabled}
          onChange={(e) => patch({ [key]: e.target.checked })}
        />
        {copy(label)}
      </label>
    )
  }
  const addHoliday = () => {
    if (holiday) {
      patch({ holidays: [...new Set([...p.holidays, holiday])].sort() })
      setHoliday('')
    }
  }
  return (
    <Dialog
      wide
      title={product ? 'Edit product' : 'New product'}
      submit={product ? 'Save version' : 'Create product'}
      onSave={(f) => {
        const policy = {
          ...p,
          minimum: toPaise(required(f, 'minimum')),
          maximum: toPaise(required(f, 'maximum')),
          grace: Number(value(f, 'grace')),
          offset: Number(value(f, 'offset')),
          holidays: holiday ? [...new Set([...p.holidays, holiday])].sort() : p.holidays,
        }
        checkPolicy(policy, freq)
        const next: Product = {
          id: product?.id ?? serial('PR', data.products.length + 1),
          name: required(f, 'name'),
          frequency: freq,
          interval: freq === 'Custom' ? Number(value(f, 'interval')) : freq === 'Weekly' ? 7 : 1,
          count: Number(value(f, 'count')),
          rate: toPaise(required(f, 'rate')),
          version: (product?.version ?? 0) + 1,
          active: value(f, 'status') === 'Active',
          policy,
        }
        if (
          !/^\d{1,3}(\.\d{1,2})?$/.test(required(f, 'rate')) ||
          !Number.isInteger(next.count) ||
          next.count < 1 ||
          next.count > 365 ||
          policy.maximum < next.count ||
          (!next.rate && policy.repayment !== 'installments') ||
          (policy.upfront && next.rate * (policy.ratePeriod === 'term' ? 1 : next.count) >= 10000)
        )
          throw new Error('Check product rules')
        change(
          product ? 'Product version saved' : 'Product created',
          next.name,
          (b) => {
            if (product) b.products[b.products.findIndex((x) => x.id === product.id)] = next
            else b.products.push(next)
          },
          { op: 'product', ...next, id: product?.id },
        )
      }}
    >
      <div className="fields">
        <TextField label="Product name" name="name" defaultValue={product?.name} />
        <SelectField
          label="Status"
          name="status"
          options={['Active', 'Suspended']}
          defaultValue={product && !product.active ? 'Suspended' : 'Active'}
        />
      </div>
      <section className="rule-section">
        <h3>
          <HandCoins size={18} />
          {copy('Loan terms')}
        </h3>
        <div className="fields">
          <SelectField
            label="Frequency"
            options={[...frequencies]}
            value={freq}
            onChange={(e) => {
              setFreq(e.target.value as Frequency)
              patch({ weekday: 0, monthDay: 0 })
            }}
          />
          <TextField
            label="Installments"
            type="number"
            min={1}
            max={365}
            name="count"
            defaultValue={product?.count}
          />
          {freq === 'Custom' && (
            <TextField
              label="Interval in days"
              name="interval"
              type="number"
              min={1}
              max={365}
              defaultValue={product?.interval}
            />
          )}
          {choice('repayment', 'Repayment type', repaymentNames)}
          {choice('basis', 'Interest calculation', {
            flat: 'Flat rate',
            reducing: 'Reducing balance',
          })}
          {choice('rounding', 'Round interest to', {
            paise: 'Nearest paise',
            rupee: 'Nearest rupee',
          })}
          {choice(
            'ratePeriod',
            'Rate period',
            p.basis === 'flat' ? { term: 'Full term', cycle: cycle(freq) } : { cycle: cycle(freq) },
          )}
          <TextField
            label={p.ratePeriod === 'term' ? 'Flat rate per term (%)' : 'Rate per period (%)'}
            name="rate"
            inputMode="decimal"
            pattern="[0-9]{1,3}([.][0-9]{1,2})?"
            defaultValue={product ? fromPaise(product.rate) : ''}
          />
          <TextField
            label="Minimum principal (₹)"
            name="minimum"
            inputMode="decimal"
            defaultValue={fromPaise(p.minimum)}
          />
          <TextField
            label="Maximum principal (₹)"
            name="maximum"
            inputMode="decimal"
            defaultValue={fromPaise(p.maximum)}
          />
        </div>
        {p.basis === 'flat' &&
          p.repayment === 'installments' &&
          toggle('upfront', 'Deduct all interest at disbursement')}
        <p>
          {copy(
            p.basis === 'reducing'
              ? 'Future interest adjusts after principal payments. No advance interest.'
              : p.upfront
                ? 'Only principal is collected after disbursement.'
                : p.ratePeriod === 'term'
                  ? 'Interest is calculated once for the full term.'
                  : 'Interest is charged on the original principal each period.',
          )}
        </p>
      </section>
      <section className="rule-section">
        <h3>
          <CalendarDays size={18} />
          {copy('Collection calendar')}
        </h3>
        <div className="fields">
          <TextField
            label="Default first due after (days)"
            name="offset"
            type="number"
            min={0}
            max={365}
            defaultValue={p.offset}
          />
          <TextField
            label="Grace period (days)"
            name="grace"
            type="number"
            min={0}
            max={365}
            defaultValue={p.grace}
          />
          {freq === 'Weekly' && (
            <SelectField
              label="Collection weekday"
              value={p.weekday}
              options={[
                ['0', copy('Use first date')],
                ...days.map((d, i): [string, string] => [String(i + 1), copy(d)]),
              ]}
              onChange={(e) => patch({ weekday: Number(e.target.value) })}
            />
          )}
          {freq === 'Monthly' && (
            <SelectField
              label="Day of month"
              value={p.monthDay}
              options={[
                ['0', copy('Use first date')],
                ['32', copy('Month end')],
                ...Array.from({ length: 31 }, (_, i) => String(i + 1)),
              ]}
              onChange={(e) => patch({ monthDay: Number(e.target.value) })}
            />
          )}
          {choice('missed', 'Missed collection', {
            carry: 'Carry unpaid amount forward',
            extend: 'Allow one-period extension',
          })}
        </div>
        <fieldset>
          <legend>{copy('Skip collection days')}</legend>
          <div className="rule-days">
            {days.map((d, i) => (
              <label key={d}>
                <input
                  type="checkbox"
                  checked={p.excluded.includes(i + 1)}
                  onChange={(e) =>
                    patch({
                      excluded: e.target.checked
                        ? [...p.excluded, i + 1]
                        : p.excluded.filter((v) => v !== i + 1),
                    })
                  }
                />
                {copy(d)}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="actions">
          <TextField
            label="Holiday"
            type="date"
            required={false}
            value={holiday}
            onChange={(e) => setHoliday(e.target.value)}
          />
          <button className="link" type="button" disabled={!holiday} onClick={addHoliday}>
            {copy('Add holiday')}
          </button>
        </div>
        {p.holidays.length > 0 && (
          <div className="rule-days">
            {p.holidays.map((d) => (
              <button
                type="button"
                key={d}
                onClick={() => patch({ holidays: p.holidays.filter((x) => x !== d) })}
              >
                {d} ×
              </button>
            ))}
          </div>
        )}
        <p>
          {copy('Skipped dates move to the next collection day. Grace delays overdue status only.')}
        </p>
      </section>
      <section className="rule-section">
        <h3>
          <SlidersHorizontal size={18} />
          {copy('Payment rules')}
        </h3>
        <div className="fields">
          {choice('allocation', 'Oldest installment first', {
            principal: 'Principal first',
            interest: 'Interest first',
          })}
          {choice(
            'settlement',
            'Early settlement',
            p.upfront
              ? { disabled: 'Disabled', full: 'Full balance' }
              : { disabled: 'Disabled', full: 'Full balance', due_only: 'Waive future interest' },
          )}
          {choice(
            'renewal',
            'Renewal',
            p.settlement === 'disabled'
              ? { disabled: 'Disabled', separate: 'Keep both loans open' }
              : {
                  disabled: 'Disabled',
                  separate: 'Keep both loans open',
                  offset: 'Deduct previous settlement',
                },
          )}
        </div>
        {toggle('partial', 'Allow partial payments', p.repayment === 'flexible')}
        {p.partial &&
          toggle('manualSplit', 'Allow staff to choose the principal and interest split')}
        {toggle('advance', 'Allow advance installments')}
        {p.repayment === 'flexible' && (
          <p>{copy('Flexible principal may be paid before maturity.')}</p>
        )}
      </section>
      <p className="demo-note">{copy('Development only. Review all terms before approval.')}</p>
    </Dialog>
  )
}

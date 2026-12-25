import { useState, useRef, useEffect, useId } from 'react'
import type { ReactNode, ComponentProps, FormEvent } from 'react'
import { Search, X, ChevronLeft, ChevronRight, ArrowRight, Inbox } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Field, FieldLabel } from '@/components/ui/field'
import i18n from '@/i18n'
import { formatMoney } from '@/i18n/format'
import { fromPaise } from '../domain/book'
import { useDesk } from './context'
import { dictionaries } from './translations'
export const copy = (key: string) =>
  Object.hasOwn(dictionaries[i18n.language] ?? {}, key) ? dictionaries[i18n.language]![key]! : key
export const money = (v: number) => formatMoney(fromPaise(v)).replace(/\.00$/, '')
export const dateLabel = (v: string, short = false) =>
  v
    ? new Intl.DateTimeFormat(i18n.language + '-IN', {
        day: 'numeric',
        month: 'short',
        year: short ? undefined : 'numeric',
        timeZone: 'UTC',
      }).format(new Date(v.slice(0, 10) + 'T00:00:00Z'))
    : '—'
export function Avatar({ name }: { name: string }) {
  return (
    <span className={'avatar shade' + (name.charCodeAt(0) % 5)} aria-hidden>
      {name
        .split(' ')
        .map((s) => s[0])
        .join('')
        .slice(0, 2)
        .toUpperCase()}
    </span>
  )
}
export function Person({
  name,
  sub,
  onClick,
}: {
  name: string
  sub?: string
  onClick?: () => void
}) {
  const contents = (
    <>
      <Avatar name={name} />
      <span>
        <b>{name}</b>
        {sub && <small>{sub}</small>}
      </span>
    </>
  )
  return onClick ? (
    <button className="who" onClick={onClick}>
      {contents}
    </button>
  ) : (
    <div className="who">{contents}</div>
  )
}
export function Status({ value }: { value: string }) {
  const tone = ['Active', 'Posted', 'Paid', 'Closed', 'Approved', 'Accepted'].includes(value)
    ? 'green'
    : ['Overdue', 'Reversed', 'Suspended', 'Cancelled'].includes(value)
      ? 'red'
      : ['Pending', 'Requested', 'Partial', 'Invited', 'Draft'].includes(value)
        ? 'orange'
        : 'blue'
  return <span className={'pill ' + tone}>{copy(value)}</span>
}
export function Title({
  title,
  description,
  children,
}: {
  title: string
  description?: string
  children?: ReactNode
}) {
  return (
    <div className="title-row">
      <div>
        <h1>{copy(title)}</h1>
        {description && <p>{copy(description)}</p>}
      </div>
      <div className="actions">{children}</div>
    </div>
  )
}
export function Panel({
  title,
  tools,
  children,
  extra = '',
}: {
  title?: string
  tools?: ReactNode
  children: ReactNode
  extra?: string
}) {
  return (
    <section className={'panel ' + extra}>
      {(title || tools) && (
        <div className="panel-head">
          <h2>{copy(title ?? '')}</h2>
          {tools}
        </div>
      )}
      {children}
    </section>
  )
}
export function More({ to, label = 'View all' }: { to: string; label?: string }) {
  const { go } = useDesk()
  return (
    <button className="link" onClick={() => go(to)}>
      {copy(label)}
      <ArrowRight />
    </button>
  )
}
export function Pick({
  value,
  onChange,
  options,
  label,
}: {
  value: string
  onChange: (value: string) => void
  options: (string | [string, string])[]
  label: string
}) {
  return (
    <select aria-label={copy(label)} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map((o) =>
        typeof o === 'string' ? (
          <option key={o} value={o}>
            {copy(o)}
          </option>
        ) : (
          <option key={o[0]} value={o[0]}>
            {o[1]}
          </option>
        ),
      )}
    </select>
  )
}
export function Tabs({
  options,
  value,
  onChange,
}: {
  options: string[]
  value: string
  onChange: (s: string) => void
}) {
  return (
    <div className="segments">
      {options.map((o) => (
        <button key={o} aria-pressed={value === o} onClick={() => onChange(o)}>
          {copy(o)}
        </button>
      ))}
    </div>
  )
}
export function Table({
  headers,
  rows,
  empty = 'No records found',
}: {
  headers: string[]
  rows: ReactNode[][]
  empty?: string
}) {
  if (!rows.length)
    return (
      <div className="blank">
        <Inbox />
        {copy(empty)}
      </div>
    )
  return (
    <div className="grid-scroll">
      <table>
        <thead>
          <tr>
            {headers.map((h, i) => (
              <th key={i}>{copy(h)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((v, n) => (
                <td data-label={headers[n] ? copy(headers[n]) : undefined} key={n}>
                  {v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
export function Directory<T>({
  items,
  headers,
  search,
  row,
  children,
  onSearch,
}: {
  items: T[]
  onSearch?: (s: string) => void
  headers: string[]
  search: (item: T) => string
  row: (item: T) => ReactNode[]
  children?: ReactNode
}) {
  const [q, query] = useState(''),
    [page, jump] = useState(0)
  const list = items.filter((i) => search(i).toLowerCase().includes(q.toLowerCase().trim()))
  const pages = Math.ceil(list.length / 10),
    current = Math.max(0, Math.min(page, pages - 1))
  return (
    <Panel extra="directory">
      <div className="tools">
        <label className="find">
          <Search />
          <input
            type="search"
            aria-label={copy('Search')}
            placeholder={copy('Search') + '…'}
            value={q}
            onChange={(e) => {
              query(e.target.value)
              onSearch?.(e.target.value)
              jump(0)
            }}
          />
        </label>
        {children}
      </div>
      <Table headers={headers} rows={list.slice(current * 10, current * 10 + 10).map(row)} />
      {list.length > 0 && (
        <div className="table-foot">
          <span>
            {current * 10 + 1}–{Math.min(current * 10 + 10, list.length)} / {list.length}
          </span>
          {pages > 1 && (
            <div className="actions">
              <Button
                size="icon-sm"
                aria-label={copy('Previous')}
                variant="outline"
                disabled={!current}
                onClick={() => jump(current - 1)}
              >
                <ChevronLeft />
              </Button>
              <Button
                size="icon-sm"
                aria-label={copy('Next')}
                variant="outline"
                disabled={current === pages - 1}
                onClick={() => jump(current + 1)}
              >
                <ChevronRight />
              </Button>
            </div>
          )}
        </div>
      )}
    </Panel>
  )
}
export function Dialog({
  title,
  children,
  submit,
  onSave,
  wide = false,
  disabled = false,
}: {
  title: string
  children: ReactNode
  submit?: string
  onSave?: (data: FormData) => void
  wide?: boolean
  disabled?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const { close, saving, saveError } = useDesk()
  const id = useId()
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  const [error, setError] = useState('')
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')
    try {
      if (!disabled && !saving) onSave?.(new FormData(e.currentTarget))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Try again')
    }
  }
  return (
    <dialog
      ref={ref}
      className={wide ? 'wide' : ''}
      aria-labelledby={id}
      aria-busy={saving}
      onCancel={(e) => {
        if (saving) e.preventDefault()
        else close()
      }}
    >
      <form onSubmit={save}>
        <header>
          <h2 id={id}>{copy(title)}</h2>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={copy('Close')}
            disabled={saving}
            onClick={close}
          >
            <X />
          </Button>
        </header>
        <div className="dialog-content">
          {children}
          {saveError && (
            <p className="error" role="alert">
              {copy(saveError)}
            </p>
          )}
          {error && (
            <p className="error" role="alert">
              {copy(error)}
            </p>
          )}
        </div>
        {submit && (
          <footer>
            <Button type="button" disabled={saving} variant="outline" onClick={close}>
              {copy('Cancel')}
            </Button>
            <Button disabled={disabled || saving} type="submit">
              {copy(submit)}
            </Button>
          </footer>
        )}
      </form>
    </dialog>
  )
}
export function TextField({ label, ...props }: ComponentProps<'input'> & { label: string }) {
  const id = useId()
  return (
    <Field>
      <FieldLabel htmlFor={id}>{copy(label)}</FieldLabel>
      <Input id={id} required maxLength={100} {...props} />
    </Field>
  )
}
export function SelectField({
  label,
  options,
  ...props
}: ComponentProps<'select'> & { label: string; options: (string | [string, string])[] }) {
  const id = useId()
  return (
    <Field>
      <FieldLabel htmlFor={id}>{copy(label)}</FieldLabel>
      <select id={id} required {...props}>
        {options.map((o) =>
          typeof o === 'string' ? (
            <option value={o} key={o}>
              {copy(o)}
            </option>
          ) : (
            <option key={o[0]} value={o[0]}>
              {o[1]}
            </option>
          ),
        )}
      </select>
    </Field>
  )
}
export function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="facts">
      {items.map(([title, value]) => (
        <div key={title}>
          <dt>{copy(title)}</dt>
          <dd>{value === '' || value == null ? '—' : value}</dd>
        </div>
      ))}
    </dl>
  )
}
export function value(fd: FormData, key: string) {
  return String(fd.get(key) ?? '').trim()
}
export function required(fd: FormData, key: string) {
  const field = value(fd, key)
  if (!field) throw new Error('Complete the required fields')
  return field
}
export function Summary({ items }: { items: [string, ReactNode][] }) {
  return (
    <div className="summary">
      {items.map(([k, v]) => (
        <div key={k}>
          <small>{copy(k)}</small>
          <strong>{v}</strong>
        </div>
      ))}
    </div>
  )
}

import { useState } from 'react'
import {
  AreaChart,
  Area,
  CartesianGrid,
  Tooltip,
  XAxis,
  YAxis,
  ResponsiveContainer,
} from 'recharts'
import {
  ArrowUpRight,
  Banknote,
  Wallet,
  AlarmClock,
  HandCoins,
  Users,
  Building2,
  Plus,
  CalendarDays,
  Landmark,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { advance, sum } from '../domain/book'
import { useDesk } from './context'
import { Panel, More, Table, Person, Status, Title, Pick, money, copy, dateLabel } from './ui'

type Metric = [string, string, string, LucideIcon, string]
function Metrics({ list }: { list: Metric[] }) {
  const { go } = useDesk()
  return (
    <div className="stats">
      {list.map(([label, value, sub, Icon, route]) => (
        <button key={label} onClick={() => go(route)}>
          <span>
            <i>
              <Icon />
            </i>
            {copy(label)}
            <ArrowUpRight />
          </span>
          <strong>{value}</strong>
          <small>{sub}</small>
        </button>
      ))}
    </div>
  )
}
export function Dashboard() {
  const { platform, positions, owner, data, day, go, open, collector, agent } = useDesk()
  const running = positions.filter((p) => p.loan.stage === 'Active')
  const overdue = running.filter((p) => p.overdue > 0)
  const dues = running.filter((p) => p.due > 0).sort((a, b) => b.overdue - a.overdue)
  const payments = data.payments.filter(
    (p) => (!collector || p.agent === agent) && p.method !== 'Renewal' && p.status !== 'Reversed',
  )
  const received = payments.filter((p) => p.date === day)
  const onTime = running.filter((p) => p.balance > 0 && !p.overdue).length
  const live = data.companies.filter((c) => c.active).length
  const companySummary: Metric[] = [
    ['Companies', String(data.companies.length), live + ' ' + copy('Active'), Building2, 'tenants'],
    [
      'Customers',
      String(sum(data.companies, (c) => c.customers)),
      copy('Across all companies'),
      Users,
      'reports',
    ],
    [
      'Outstanding',
      money(sum(data.companies, (c) => c.outstanding)),
      sum(data.companies, (c) => c.loans) + ' ' + copy('Active loans'),
      Wallet,
      'reports',
    ],
    [
      'Collected',
      money(sum(data.companies, (c) => c.collected)),
      copy('Last 30 days'),
      Banknote,
      'reports',
    ],
  ]
  const title = collector ? 'My dashboard' : 'Dashboard'
  return (
    <>
      <Title title={title} description={dateLabel(day)}>
        {platform ? (
          <Button onClick={() => open('company')}>
            <Plus />
            {copy('Add company')}
          </Button>
        ) : (
          <>
            <Button variant="outline" onClick={() => open('customer')}>
              <Plus />
              {copy('Add customer')}
            </Button>
            {owner ? (
              <Button onClick={() => open('new-loan')}>
                <Plus />
                {copy('New loan')}
              </Button>
            ) : (
              <Button onClick={() => go('collections')}>
                <HandCoins />
                {copy('Collect payment')}
              </Button>
            )}
          </>
        )}
      </Title>
      <Metrics
        list={
          platform
            ? companySummary
            : [
                [
                  'Collected today',
                  money(sum(received, (p) => p.amount)),
                  received.length + ' ' + copy(received.length === 1 ? 'Payment' : 'Payments'),
                  HandCoins,
                  'payments',
                ],
                [
                  'Due now',
                  money(sum(dues, (p) => p.due)),
                  dues.length + ' ' + copy('Loans due'),
                  CalendarDays,
                  'collections',
                ],
                [
                  'Outstanding',
                  money(sum(running, (p) => p.balance)),
                  copy('Principal') +
                    ' ' +
                    money(sum(running, (p) => p.principalLeft)) +
                    ' · ' +
                    copy('Interest') +
                    ' ' +
                    money(sum(running, (p) => p.interestLeft)),
                  Landmark,
                  'loans',
                ],
                [
                  'Overdue',
                  money(sum(overdue, (p) => p.overdue)),
                  overdue.length + ' ' + copy('Loans overdue'),
                  AlarmClock,
                  'overdue',
                ],
              ]
        }
      />
      <div className="overview">
        {platform ? (
          <Panel title="Company performance" tools={<More to="reports" label="Reports" />}>
            <div className="bars">
              {data.companies.map((c) => (
                <button key={c.id} onClick={() => open('company-detail', c.id)}>
                  <span>
                    {c.name}
                    <b>{money(c.outstanding)}</b>
                  </span>
                  <i>
                    <b
                      style={{
                        width:
                          (100 * c.outstanding) /
                            Math.max(1, ...data.companies.map((t) => t.outstanding)) +
                          '%',
                      }}
                    />
                  </i>
                </button>
              ))}
            </div>
            <p className="fine">
              {copy('Outstanding')} · {copy('Across all companies')}
            </p>
          </Panel>
        ) : (
          <Trend />
        )}
        <Distribution
          rows={
            platform
              ? [
                  ['Active', live, '#008778'],
                  ['Suspended', data.companies.length - live, '#ea8558'],
                ]
              : [
                  ['On track', onTime, '#0c9383'],
                  ['Overdue', overdue.length, '#ee9860'],
                  ['Closed', running.length - onTime - overdue.length, '#819bbf'],
                  ...(owner
                    ? [
                        [
                          'Awaiting disbursement',
                          positions.filter((p) => p.status === 'Approved' || p.status === 'Draft')
                            .length,
                          '#625f9f',
                        ] as [string, number, string],
                      ]
                    : []),
                ]
          }
        />
      </div>
      {platform ? (
        <Panel title="Companies" tools={<More to="tenants" />}>
          <Table
            headers={['Company', 'Owner', 'Customers', 'Status', 'Outstanding']}
            rows={data.companies
              .slice(0, 5)
              .map((c) => [
                <Person name={c.name} sub={c.city} onClick={() => open('company-detail', c.id)} />,
                c.owner,
                c.customers,
                <Status value={c.active ? 'Active' : 'Suspended'} />,
                money(c.outstanding),
              ])}
          />
        </Panel>
      ) : (
        <Panel title="Collection queue" tools={<More to="collections" />}>
          <Table
            headers={['Customer', 'Loan ID', 'Due date', 'Due now', 'Status', '']}
            rows={dues.slice(0, 5).map((p) => [
              <Person
                name={p.borrower.name}
                sub={p.borrower.id}
                onClick={() => open('customer-detail', p.borrower.id)}
              />,
              <button className="link" onClick={() => open('loan', p.loan.id)}>
                {p.loan.id}
              </button>,
              dateLabel(p.next!.date),
              <b>{money(p.due)}</b>,
              <Status value={p.next!.state} />,
              <Button variant="outline" size="sm" onClick={() => open('collect', p.loan.id)}>
                {copy('Collect')}
              </Button>,
            ])}
          />
        </Panel>
      )}
    </>
  )
}
function Trend() {
  const { day, data, collector, agent } = useDesk()
  const [span, setSpan] = useState('7')
  const series = Array.from({ length: +span }, (_, i) => {
    const date = advance(day, 1 + i - Number(span))
    return {
      label: dateLabel(date, true),
      value: sum(data.payments, (p) =>
        (!collector || p.agent === agent) &&
        p.method !== 'Renewal' &&
        p.status !== 'Reversed' &&
        p.date === date
          ? p.amount
          : 0,
      ),
    }
  })
  return (
    <Panel
      title="Collection trend"
      tools={
        <Pick
          label="Period"
          value={span}
          onChange={setSpan}
          options={['7', '14', '30'].map((v) => [v, copy('Last ' + v + ' days')])}
        />
      }
    >
      <div className="trend-total">
        {money(sum(series, (r) => r.value))} <small>{copy('Collected')}</small>
      </div>
      <div className="trend" aria-label={copy('Collection trend')}>
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <AreaChart data={series} margin={{ left: 0, right: 20, top: 14, bottom: 0 }}>
            <defs>
              <linearGradient id="income" x1="0" x2="0" y1="0" y2="1">
                <stop stopColor="#11a497" stopOpacity=".24" />
                <stop offset="100%" stopColor="#11a497" stopOpacity=".01" />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} strokeDasharray="4 4" stroke="#dce6ea" />
            <XAxis
              axisLine={false}
              tickLine={false}
              dataKey="label"
              tickMargin={10}
              minTickGap={18}
              fontSize={12}
              stroke="#637887"
            />
            <YAxis
              width={60}
              axisLine={false}
              tickLine={false}
              tickFormatter={(v) =>
                new Intl.NumberFormat('en-IN', {
                  notation: 'compact',
                  style: 'currency',
                  currency: 'INR',
                  maximumFractionDigits: 1,
                }).format(v / 100)
              }
              fontSize={12}
              stroke="#637887"
            />
            <Tooltip
              formatter={(v) => money(Number(v))}
              contentStyle={{ borderRadius: 10, borderColor: '#dce6ea' }}
            />
            <Area
              type="monotone"
              name={copy('Collected')}
              dataKey="value"
              strokeWidth={3}
              stroke="#008777"
              fill="url(#income)"
              isAnimationActive={false}
              dot={span === '7' ? { r: 4, strokeWidth: 2, fill: 'white' } : false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </Panel>
  )
}
function Distribution({ rows }: { rows: [string, number, string][] }) {
  const { platform, go } = useDesk()
  const total = sum(rows, (r) => r[1])
  let i = 0
  const colors = rows
    .filter((r) => r[1])
    .map(([, n, color]) => {
      const start = i
      i += (n / total) * 100
      return color + ' ' + start + '% ' + (i - 0.65) + '%, white ' + (i - 0.65) + '% ' + i + '%'
    })
  return (
    <Panel title={platform ? 'Company status' : 'Loan status'} extra="distribution">
      <button
        className="donut"
        onClick={() => go(platform ? 'tenants' : 'loans')}
        style={{ background: total ? 'conic-gradient(' + colors.join(',') + ')' : '#dee7ea' }}
      >
        <span>
          <strong>{total}</strong>
          {copy(platform ? 'Companies' : 'Loans')}
        </span>
      </button>
      <div className="legend">
        {rows.map(([text, count, color]) => (
          <div key={text}>
            <i style={{ background: color }} />
            {copy(text)}
            <b>{count}</b>
          </div>
        ))}
      </div>
    </Panel>
  )
}

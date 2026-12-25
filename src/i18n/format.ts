const REGION = 'en-IN'
const CURRENCY = 'INR'
const TIME_ZONE = 'Asia/Kolkata'

// Pass exact decimal strings to Intl so formatting never changes a ledger value through Number().
export function formatMoney(decimal: string, currency = CURRENCY) {
  if (!/^-?\d+(\.\d{1,2})?$/.test(decimal)) throw new RangeError('Invalid monetary value')
  const format = new Intl.NumberFormat(REGION, { style: 'currency', currency })
    .format as unknown as (value: string) => string
  return format(decimal)
}

export function formatTimestamp(instant: Date, language: string, timeZone = TIME_ZONE) {
  return new Intl.DateTimeFormat(language + '-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone,
  }).format(instant)
}

import { expect, test } from 'vitest'
import { formatMoney, formatTimestamp } from '@/i18n/format'
test('retains paise and Indian grouping for exact large decimal strings', () => {
  expect(formatMoney('1234567890123456.78')).toBe('₹1,23,45,67,89,01,23,456.78')
  expect(() => formatMoney('0.001')).toThrow()
})
test('respects the tenant business date', () => {
  const instant = new Date('2026-01-01T20:00:00Z')
  expect(formatTimestamp(instant, 'en')).toMatch(/^2 Jan/)
  expect(formatTimestamp(instant, 'en', 'UTC')).toMatch(/^1 Jan/)
})

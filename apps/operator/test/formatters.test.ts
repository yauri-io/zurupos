import { describe, expect, it } from 'vitest'
import { daysBetween, formatDay, todayInJakarta } from '../app/utils/dates'
import { formatIdr, parseRupiah } from '../app/utils/money'

describe('formatters', () => {
  it('formats and parses rupiah', () => {
    expect(formatIdr(120000)).toBe('Rp 120.000')
    expect(parseRupiah('Rp 120.000')).toBe(120000)
    expect(parseRupiah('12,5')).toBeNull()
  })
  it('formats business dates and counts days', () => {
    expect(formatDay('2026-12-10', 'id')).toBe('10 Des 2026')
    expect(formatDay('2026-12-10', 'en')).toBe('10 Dec 2026')
    expect(formatDay(null, 'id')).toBe('–')
    expect(daysBetween('2026-12-10', '2027-01-09')).toBe(30)
    expect(todayInJakarta(new Date('2026-12-10T17:30:00Z'))).toBe('2026-12-11')
  })
})

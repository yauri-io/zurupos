// Cell values → domain values (SPEC §20.6). Money is whole rupiah: `Rp`,
// spaces and thousands dots are formatting; decimals and negatives are errors.
// (\s covers no-break spaces.) Quantities take a decimal point or comma, at most 3 decimals. No floats.
import { QTY_SCALE, formatQty, parseFixed } from '../decimal.js'
import type { CellValue } from './types.js'

// Same limits as the API's schemas (http/schemas.ts Money, Qty).
export const MAX_MONEY = 999_999_999_999n
const MAX_QTY_WHOLE_DIGITS = 11

export type Parsed<T> = { ok: true; value: T } | { ok: false; code: string }
const ok = <T>(value: T): Parsed<T> => ({ ok: true, value })
const fail = <T>(code: string): Parsed<T> => ({ ok: false, code })

export const isBlank = (cell: CellValue | null | undefined): boolean => !cell || cell.text.trim() === ''

// Matching key for names: trimmed, inner whitespace collapsed, case-insensitive.
export const nameKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('id')

export const parseName = (cell: CellValue | null, max: number): Parsed<string> => {
  const text = (cell?.text ?? '').trim().replace(/\s+/g, ' ')
  if (text === '') return fail('required')
  if (text.length > max) return fail('too_long')
  return ok(text)
}

// Blank → null; anything else through `parse`.
export const blankOr =
  <T>(parse: (cell: CellValue | null) => Parsed<T>) =>
  (cell: CellValue | null): Parsed<T | null> =>
    isBlank(cell) ? ok(null) : parse(cell)

export const parseOptionalName = (cell: CellValue | null, max: number): Parsed<string | null> =>
  isBlank(cell) ? ok(null) : parseName(cell, max)

export const parseMoney = (cell: CellValue | null): Parsed<bigint> => {
  if (isBlank(cell) || !cell) return fail('required')
  if (cell.numeric) {
    if (cell.text.startsWith('-')) return fail('money_negative')
    if (!/^\d+$/.test(cell.text)) return fail('money_not_whole')
    return bounded(BigInt(cell.text))
  }
  const text = cell.text.replace(/\s/g, '').replace(/^rp\.?/i, '')
  if (text.startsWith('-')) return fail('money_negative')
  if (/^\d+$/.test(text)) return bounded(BigInt(text))
  if (/^\d{1,3}(\.\d{3})+$/.test(text)) return bounded(BigInt(text.replace(/\./g, '')))
  if (/^\d+([.,]\d+)+$/.test(text)) return fail('money_not_whole')
  return fail('money_invalid')
}

const bounded = (v: bigint): Parsed<bigint> => (v > MAX_MONEY ? fail('money_too_large') : ok(v))

export const parseOptionalMoney = (cell: CellValue | null): Parsed<bigint> =>
  isBlank(cell) ? ok(0n) : parseMoney(cell)

// > 0 (or ≥ 0 with allowZero), at most 3 decimals, canonical string out.
export const parseQtyCell = (cell: CellValue | null, opts: { allowZero?: boolean } = {}): Parsed<string> => {
  if (isBlank(cell) || !cell) return fail('required')
  let text = cell.text.trim().replace(/\s/g, '')
  if (!cell.numeric && !text.includes('.') && (text.match(/,/g) ?? []).length === 1) {
    text = text.replace(',', '.')
  }
  if (text.startsWith('-')) return fail('qty_not_positive')
  if (!/^\d+(\.\d+)?$/.test(text)) return fail('qty_invalid')
  let scaled: bigint
  try {
    scaled = parseFixed(text, QTY_SCALE)
  } catch {
    return fail('qty_too_many_decimals')
  }
  if (scaled === 0n && !opts.allowZero) return fail('qty_not_positive')
  const value = formatQty(scaled)
  if ((value.split('.')[0] ?? '').length > MAX_QTY_WHOLE_DIGITS) return fail('qty_too_large')
  return ok(value)
}

export const parseCount = (cell: CellValue | null, max: number): Parsed<number | null> => {
  if (isBlank(cell) || !cell) return ok(null)
  const text = cell.text.trim()
  if (!/^\d+$/.test(text)) return fail('count_invalid')
  const n = Number(text)
  return n > max ? fail('count_too_large') : ok(n)
}

// Text from a list of allowed words (case-insensitive).
export const parseWord = <T extends string>(
  cell: CellValue | null,
  words: Record<string, T>,
): Parsed<T | null> => {
  if (isBlank(cell) || !cell) return ok(null)
  const word = words[cell.text.trim().toLocaleLowerCase('id')]
  return word === undefined ? fail('word_invalid') : ok(word)
}

// `ya` (or yes / true / 1 / x) is true; blank, `tidak` or `no` is false.
export const parseYes = (cell: CellValue | null): Parsed<boolean> => {
  if (isBlank(cell) || !cell) return ok(false)
  const t = cell.text.trim().toLocaleLowerCase('id')
  if (['ya', 'y', 'yes', 'true', '1', 'x', '✓'].includes(t)) return ok(true)
  if (['tidak', 'no', 'false', '0', 'n'].includes(t)) return ok(false)
  return fail('yes_invalid')
}

// A comma-separated list of names, in order, blanks dropped.
export const parseNameList = (cell: CellValue | null, max: number): Parsed<string[]> => {
  if (isBlank(cell) || !cell) return ok([])
  const names = cell.text
    .split(/[,;]/)
    .map((s) => s.trim().replace(/\s+/g, ' '))
    .filter((s) => s !== '')
  if (names.some((n) => n.length > max)) return fail('too_long')
  return ok(names)
}

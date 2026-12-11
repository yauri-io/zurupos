// Money and quantity cells (SPEC §20.6): whole rupiah with Rp/dots/spaces as
// formatting; quantities > 0 with at most 3 decimals; never a float.
import { describe, expect, it } from 'vitest'
import {
  nameKey,
  parseMoney,
  parseNameList,
  parseQtyCell,
  parseYes,
} from '../../../src/domain/menu-import/cells.js'
import { normalizeNumber } from '../../../src/xlsx/number.js'
import { cell } from './helpers.js'

const money = (v: string | number) => parseMoney(cell(v))
const qty = (v: string | number) => parseQtyCell(cell(v))

describe('money', () => {
  it.each([
    ['25000', 25000n],
    ['Rp 25.000', 25000n],
    ['Rp25.000', 25000n],
    ['rp. 1.250.000', 1250000n],
    ['25 000', 25000n],
    ['0', 0n],
  ])('text %s → %s', (text, value) => {
    expect(money(text)).toEqual({ ok: true, value })
  })

  it('numeric cells are whole numbers', () => {
    expect(money(25000)).toEqual({ ok: true, value: 25000n })
    expect(parseMoney({ text: '25000.5', numeric: true })).toEqual({ ok: false, code: 'money_not_whole' })
  })

  it.each([
    ['25000.5', 'money_not_whole'],
    ['25,5', 'money_not_whole'],
    ['25.5', 'money_not_whole'],
    ['-5000', 'money_negative'],
    ['Rp -5.000', 'money_negative'],
    ['dua puluh', 'money_invalid'],
    ['1000000000000', 'money_too_large'],
  ])('text %s → %s', (text, code) => {
    expect(money(text)).toEqual({ ok: false, code })
  })

  it('blank is required', () => {
    expect(parseMoney(null)).toEqual({ ok: false, code: 'required' })
  })
})

describe('quantity', () => {
  it.each([
    ['18', '18'],
    ['0.5', '0.5'],
    ['0,5', '0.5'],
    ['150.000', '150'],
    ['12.125', '12.125'],
  ])('%s → %s', (text, value) => {
    expect(qty(text)).toEqual({ ok: true, value })
  })

  it.each([
    ['0', 'qty_not_positive'],
    ['-1', 'qty_not_positive'],
    ['1.2345', 'qty_too_many_decimals'],
    ['banyak', 'qty_invalid'],
    ['1.000,5', 'qty_invalid'],
  ])('%s → %s', (text, code) => {
    expect(qty(text)).toEqual({ ok: false, code })
  })

  it('zero is allowed where asked (low-stock threshold)', () => {
    expect(parseQtyCell(cell(0), { allowZero: true })).toEqual({ ok: true, value: '0' })
  })
})

describe('numeric cells from the file', () => {
  it.each([
    ['25000', '25000'],
    ['0.30000000000000004', '0.3'],
    ['1.8E-2', '0.018'],
    ['1E+6', '1000000'],
    ['17.999999999999996', '18'],
    ['-2.5', '-2.5'],
    ['0', '0'],
  ])('%s → %s', (raw, value) => {
    expect(normalizeNumber(raw)).toBe(value)
  })

  it('rejects what is not a number', () => {
    expect(normalizeNumber('abc')).toBeNull()
    expect(normalizeNumber('')).toBeNull()
  })
})

describe('names and words', () => {
  it('match trimmed, case-insensitive, inner spaces collapsed', () => {
    expect(nameKey('  Kopi  Susu ')).toBe(nameKey('kopi susu'))
  })

  it('lists split on commas, in order', () => {
    expect(parseNameList(cell('Ukuran, Gula ,, Susu'), 60)).toEqual({
      ok: true,
      value: ['Ukuran', 'Gula', 'Susu'],
    })
  })

  it('ya / blank / tidak', () => {
    expect(parseYes(cell('Ya'))).toEqual({ ok: true, value: true })
    expect(parseYes(null)).toEqual({ ok: true, value: false })
    expect(parseYes(cell('tidak'))).toEqual({ ok: true, value: false })
    expect(parseYes(cell('mungkin'))).toEqual({ ok: false, code: 'yes_invalid' })
  })
})

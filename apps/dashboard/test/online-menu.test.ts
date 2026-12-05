import { describe, expect, it } from 'vitest'
import {
  LOAD_ANIMATIONS,
  SLUG_RE,
  fitWithin,
  normalizeHex,
  previewShop,
  type MenuLook,
  hoursBody,
  hoursRows,
  normalizeInstagram,
  normalizeWhatsapp,
  suggestSlug,
  whatsappForDisplay,
} from '../app/utils/online-menu'

describe('suggestSlug', () => {
  it.each([
    ['Kopi Demo', 'kopi-demo'],
    ['Kopi Senja & Roti', 'kopi-senja-roti'],
    ['  Warung Kopi  "Pak Darmo"  ', 'warung-kopi-pak-darmo'],
    ['Café Crème', 'cafe-creme'],
    ['Boba!!!', 'boba'],
    ['K1', 'k1-menu'],
    ['☕', 'menu-toko'],
    ['A'.repeat(60), 'a'.repeat(40)],
    [`${'kopi '.repeat(8)}x`, 'kopi-kopi-kopi-kopi-kopi-kopi-kopi-kopi'],
  ])('%s → %s', (name, slug) => {
    expect(suggestSlug(name)).toBe(slug)
    expect(SLUG_RE.test(suggestSlug(name))).toBe(true)
  })
})

describe('SLUG_RE matches the API pattern', () => {
  it.each(['abc', 'kopi-demo', 'a-b-c', '123', 'x'.repeat(40)])('accepts %s', (s) => {
    expect(SLUG_RE.test(s)).toBe(true)
  })
  it.each(['ab', 'x'.repeat(41), '-abc', 'abc-', 'a--b', 'Kopi', 'kopi_demo', 'kopí'])('rejects %s', (s) => {
    expect(SLUG_RE.test(s)).toBe(false)
  })
})

describe('normalizeWhatsapp', () => {
  it.each([
    ['0812 3456 7890', '6281234567890'],
    ['+62 812-3456-7890', '6281234567890'],
    ['6281234567890', '6281234567890'],
    ['(0812) 345 678', '62812345678'],
    ['', null],
    ['   ', null],
  ])('%s → %s', (input, out) => {
    expect(normalizeWhatsapp(input)).toBe(out)
  })
  it.each(['0812', 'abc', '0812 3456 7890 1234 5', '62'])('%s is invalid', (input) => {
    expect(normalizeWhatsapp(input)).toBe('invalid')
  })
  it('shows stored digits as a local number', () => {
    expect(whatsappForDisplay('6281234567890')).toBe('081234567890')
    expect(whatsappForDisplay(null)).toBe('')
  })
})

describe('normalizeInstagram', () => {
  it.each([
    ['@Kopi.Senja', 'kopi.senja'],
    ['kopi_senja', 'kopi_senja'],
    ['https://www.instagram.com/kopisenja/?hl=id', 'kopisenja'],
    ['instagram.com/kopi.demo', 'kopi.demo'],
    ['', null],
  ])('%s → %s', (input, out) => {
    expect(normalizeInstagram(input)).toBe(out)
  })
  it.each(['kopi senja', 'kopi-senja', 'x'.repeat(31)])('%s is invalid', (input) => {
    expect(normalizeInstagram(input)).toBe('invalid')
  })
})

describe('fitWithin', () => {
  it('shrinks the long side to the limit and keeps the ratio', () => {
    expect(fitWithin(4000, 3000, 2000)).toEqual({ width: 2000, height: 1500 })
    expect(fitWithin(3000, 4000, 2000)).toEqual({ width: 1500, height: 2000 })
  })
  it('never enlarges', () => {
    expect(fitWithin(800, 600, 2000)).toEqual({ width: 800, height: 600 })
  })
})

describe('hours rows', () => {
  it('seven rows Monday first; days without a row are closed', () => {
    const rows = hoursRows([{ weekday: 7, opens: '08:00', closes: '20:00' }])
    expect(rows.map((r) => r.weekday)).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(rows.filter((r) => r.open).map((r) => r.weekday)).toEqual([7])
  })
  it('round-trips to the API body with only the open days', () => {
    const saved = [
      { weekday: 1, opens: '07:00', closes: '22:00' },
      { weekday: 5, opens: '18:00', closes: '01:00' },
    ]
    expect(hoursBody(hoursRows(saved))).toEqual(saved)
  })
})

describe('look (D-096)', () => {
  const shop = { accent_color: '#6b4f3a', background_color: null, text_color: '#111111', template: 'papan' }
  const look = (over: Partial<MenuLook> = {}): MenuLook => ({
    template: 'foto',
    accent_color: '#C8873A',
    background_color: '',
    text_color: '',
    load_animation: 'rise',
    ...over,
  })

  it.each([
    ['#C8873A', '#c8873a'],
    ['  #1a1a2e ', '#1a1a2e'],
    ['', null],
    ['#fff', 'invalid'],
    ['red', 'invalid'],
  ])('normalizeHex(%s) → %s', (input, out) => {
    expect(normalizeHex(input)).toBe(out)
  })

  it('previewShop applies the unsaved look; empty means the template colour', () => {
    expect(previewShop(shop, look({ background_color: '#1A1A2E' }))).toEqual({
      template: 'foto',
      accent_color: '#c8873a',
      background_color: '#1a1a2e',
      text_color: null,
      load_animation: 'rise',
    })
  })

  it('previewShop keeps the saved colour while one is half typed', () => {
    expect(previewShop(shop, look({ accent_color: '#c88', text_color: '#12' }))).toMatchObject({
      accent_color: '#6b4f3a',
      text_color: '#111111',
    })
  })

  it('the animation choices match the API', () => {
    expect(LOAD_ANIMATIONS).toEqual(['none', 'fade', 'rise', 'cascade'])
  })
})

// D-096: the owner's background and text colours on any template. Whatever is
// picked, body text, secondary text and accent text stay at 4.5:1 or more.
import { describe, expect, it } from 'vitest'
import { contrast, MIN_CONTRAST } from '../src/accent'
import { pageStyle, palette, TEMPLATE_TOKENS, TEMPLATES } from '../src/templates'

// Every colour on a 0x33 grid per channel (216), plus a few awkward ones.
const GRID = (() => {
  const steps = ['00', '33', '66', '99', 'cc', 'ff']
  const out: string[] = ['#767676', '#777777', '#595959', '#fff9c4', '#1a1a2e', '#6b4f3a', '#c8873a']
  for (const r of steps) for (const g of steps) for (const b of steps) out.push(`#${r}${g}${b}`)
  return out
})()
const TEXTS = [null, '#000000', '#ffffff', '#808080', '#ff0000', '#fff9c4', '#1c1917']
const ACCENTS = ['#6b4f3a', '#fff9c4', '#000000', '#00ffff']

describe('palette()', () => {
  it('without choices is exactly the template', () => {
    for (const template of TEMPLATES) {
      const t = TEMPLATE_TOKENS[template]
      expect(palette(template, { accent: '#6b4f3a' })).toMatchObject({
        bg: t.bg,
        surface: t.surface,
        text: t.text,
        muted: t.muted,
        line: t.line,
        dark: false,
        text_adjusted: false,
      })
      expect(palette(template, { accent: '#6b4f3a', background: null, text: null }).muted).toBe(t.muted)
    }
  })

  it('keeps every text colour readable on any background and text choice', () => {
    let checked = 0
    for (const template of TEMPLATES)
      for (const background of GRID)
        for (const text of TEXTS) {
          const accent = ACCENTS[checked % ACCENTS.length] ?? '#6b4f3a'
          const p = palette(template, { accent, background, text })
          expect(p.bg).toBe(background)
          for (const bg of [p.bg, p.surface]) {
            expect(contrast(p.text, bg), `${template} ${background} ${text} text`).toBeGreaterThanOrEqual(
              MIN_CONTRAST,
            )
            expect(contrast(p.muted, bg), `${template} ${background} ${text} muted`).toBeGreaterThanOrEqual(
              MIN_CONTRAST,
            )
          }
          expect(contrast(p.accent_text, p.bg)).toBeGreaterThanOrEqual(MIN_CONTRAST)
          checked++
        }
    expect(checked).toBe(3 * GRID.length * TEXTS.length)
  })

  it('a dark background without a text colour gets light text, and accent text is lightened', () => {
    const p = palette('foto', { accent: '#6b4f3a', background: '#1a1a2e' })
    expect(p.dark).toBe(true)
    expect(p.text).toBe('#f7f5f2')
    expect(p.text_adjusted).toBe(false)
    // The brown accent is too dark to read on navy, so it is lightened, not blackened.
    expect(p.accent_text).not.toBe('#6b4f3a')
    expect(contrast(p.accent_text, '#ffffff')).toBeLessThan(contrast('#6b4f3a', '#ffffff'))
    // Foto's cards sit a little lighter than the page.
    expect(contrast(p.surface, '#ffffff')).toBeLessThan(contrast(p.bg, '#ffffff'))
  })

  it('keeps a readable text choice as picked and flags one it had to move', () => {
    expect(palette('papan', { accent: '#6b4f3a', text: '#123456' })).toMatchObject({
      text: '#123456',
      text_adjusted: false,
    })
    const moved = palette('papan', { accent: '#6b4f3a', background: '#1a1a2e', text: '#2a2a3e' })
    expect(moved.text_adjusted).toBe(true)
    expect(contrast(moved.text, '#1a1a2e')).toBeGreaterThanOrEqual(MIN_CONTRAST)
  })

  it('Papan keeps one flat surface; picked text changes the secondary colours too', () => {
    const p = palette('papan', { accent: '#6b4f3a', background: '#fff4e6' })
    expect(p.surface).toBe('#fff4e6')
    const q = palette('hangat', { accent: '#6b4f3a', text: '#0b3d2e' })
    expect(q.bg).toBe(TEMPLATE_TOKENS.hangat.bg)
    expect(q.muted).not.toBe(TEMPLATE_TOKENS.hangat.muted)
  })

  it('pageStyle sets the tokens and the colour scheme', () => {
    expect(pageStyle('foto', { accent: '#6b4f3a' })['color-scheme']).toBe('light')
    const dark = pageStyle('foto', { accent: '#6b4f3a', background: '#000000' })
    expect(dark).toMatchObject({ '--zm-bg': '#000000', 'color-scheme': 'dark' })
  })
})

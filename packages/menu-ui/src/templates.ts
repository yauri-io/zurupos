// Templates are style tokens on one fixed layout (D-082): switching template can
// never drop content. Each sets its own light background; the owner may replace
// the background and text colour (D-096), and palette() keeps every text colour
// readable on what they picked, light or dark.
import { accentColors, contrast, isDark, MIN_CONTRAST, parseHex, readableOn, toHex } from './accent'

export const TEMPLATES = ['foto', 'papan', 'hangat'] as const
export type Template = (typeof TEMPLATES)[number]

export type TemplateTokens = {
  bg: string
  surface: string
  text: string
  muted: string
  line: string
  radius: string
  font: string
  headingFont: string
}

export const TEMPLATE_TOKENS: Record<Template, TemplateTokens> = {
  // Photo-led cards in a grid.
  foto: {
    bg: '#f5f3f0',
    surface: '#ffffff',
    text: '#1c1917',
    muted: '#5f5750',
    line: '#e4dfd8',
    radius: '14px',
    font: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    headingFont: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  },
  // A clean text list like a chalkboard menu; good without photos.
  papan: {
    bg: '#fbfaf7',
    surface: '#fbfaf7',
    text: '#1f1f1f',
    muted: '#5e5e5e',
    line: '#d9d6cf',
    radius: '4px',
    font: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    headingFont: 'Georgia, "Times New Roman", serif',
  },
  // Soft, rounded and warm.
  hangat: {
    bg: '#fff4e6',
    surface: '#fffaf3',
    text: '#3b2a1e',
    muted: '#6e5442',
    line: '#f0dcc4',
    radius: '20px',
    font: 'ui-rounded, "SF Pro Rounded", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
    headingFont: 'ui-rounded, "SF Pro Rounded", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  },
}

export const isTemplate = (value: string): value is Template =>
  (TEMPLATES as readonly string[]).includes(value)

// The owner's look choices on top of a template (D-096). null: the template's own.
export type Look = { accent: string; background?: string | null; text?: string | null }

export type Palette = {
  bg: string
  surface: string
  text: string
  muted: string
  line: string
  accent: string
  on_accent: string
  accent_text: string
  dark: boolean
  // The picked text colour had too little contrast and was moved (shown in the dashboard).
  text_adjusted: boolean
}

// sRGB mix: 0 → a, 1 → b.
const mix = (a: string, b: string, amount: number): string => {
  const [x, y] = [parseHex(a), parseHex(b)]
  return toHex(x.map((c, i) => c + ((y[i] ?? c) - c) * amount) as [number, number, number])
}

const LIGHT_TEXT = '#f7f5f2'

// Cards a little lighter than the page; on a mid-dark page where lighter cards
// would leave white text under 4.5:1, a little darker instead.
const cardOn = (bg: string, dark: boolean): string => {
  if (!dark) return mix(bg, '#ffffff', 0.6)
  const lighter = mix(bg, '#ffffff', 0.07)
  return contrast('#ffffff', lighter) >= MIN_CONTRAST ? lighter : mix(bg, '#000000', 0.15)
}

export const palette = (template: Template, look: Look): Palette => {
  const t = TEMPLATE_TOKENS[template]
  const custom = look.background != null || look.text != null
  const bg = look.background ?? t.bg
  const dark = isDark(bg)
  // Cards sit a little lighter than the page; Papan has no cards (surface = bg).
  const surface = look.background == null ? t.surface : t.surface === t.bg ? bg : cardOn(bg, dark)
  const wanted = look.text ?? (dark && look.background != null ? LIGHT_TEXT : t.text)
  const text = readableOn(wanted, [bg, surface])
  let muted = t.muted
  let line = t.line
  if (custom) {
    // Secondary text: as close to the background as stays at 4.5:1.
    muted = text
    for (let k = 0.45; k > 0; k -= 0.05) {
      const m = mix(text, bg, k)
      if (contrast(m, bg) >= MIN_CONTRAST && contrast(m, surface) >= MIN_CONTRAST) {
        muted = m
        break
      }
    }
    line = mix(text, bg, 0.82)
  }
  return {
    bg,
    surface,
    text,
    muted,
    line,
    ...accentColors(look.accent, bg),
    dark,
    text_adjusted: look.text != null && text !== toHex(parseHex(look.text)),
  }
}

// CSS custom properties for the page root.
export const pageStyle = (template: Template, look: Look): Record<string, string> => {
  const t = TEMPLATE_TOKENS[template]
  const p = palette(template, look)
  return {
    '--zm-bg': p.bg,
    '--zm-surface': p.surface,
    '--zm-text': p.text,
    '--zm-muted': p.muted,
    '--zm-line': p.line,
    '--zm-radius': t.radius,
    '--zm-font': t.font,
    '--zm-heading-font': t.headingFont,
    '--zm-accent': p.accent,
    '--zm-on-accent': p.on_accent,
    '--zm-accent-text': p.accent_text,
    'color-scheme': p.dark ? 'dark' : 'light',
  }
}

// Building blocks for HTML report emails. Each takes plain strings (already
// formatted: money through format.ts) and escapes them; each returns one block
// for renderLayout. Tables and inline styles only, so Gmail, Outlook and Apple
// Mail all show the same thing.
import { escapeHtml as e } from './escape.js'
import { formatPct } from './format.js'
import { COLOR, FONT } from './theme.js'

const table = (rows: string, style = '') =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" ` +
  `style="border-collapse:separate;${style}">${rows}</table>`

const text = (size: number, color: string, extra = '') =>
  `font-family:${FONT};font-size:${size}px;line-height:1.45;color:${color};${extra}`

const num = 'font-variant-numeric:tabular-nums;white-space:nowrap;'

// Vertical space before a block.
const gap = (px: number, inner: string) => `<div style="padding-top:${px}px">${inner}</div>`

export type Tone = 'up' | 'down' | 'flat'

const toneOf = (pct: bigint): Tone => (pct > 0n ? 'up' : pct < 0n ? 'down' : 'flat')

// "▲ +12%" in green, "▼ -5%" in red, "0%" in neutral.
export const changeBadge = (pct: bigint): string => {
  const tone = toneOf(pct)
  const [bg, fg, arrow] =
    tone === 'up'
      ? [COLOR.upBg, COLOR.upText, '▲ ']
      : tone === 'down'
        ? [COLOR.downBg, COLOR.downText, '▼ ']
        : [COLOR.track, COLOR.muted, '']
  return (
    `<span style="display:inline-block;padding:3px 10px;border-radius:999px;background:${bg};` +
    `${text(13, fg, `font-weight:700;${num}`)}">${arrow}${e(formatPct(pct))}</span>`
  )
}

// The headline number: label, big value, then an optional badge and a note.
export const hero = (i: { label: string; value: string; badge?: bigint | null; note?: string }): string =>
  gap(
    28,
    `<div style="${text(13, COLOR.muted, 'font-weight:600')}">${e(i.label)}</div>` +
      `<div class="hero" style="${text(36, COLOR.ink, `font-weight:800;line-height:1.15;letter-spacing:-0.5px;${num}`)}">${e(i.value)}</div>` +
      (i.badge != null || i.note
        ? `<div style="padding-top:10px;${text(13, COLOR.muted)}">` +
          (i.badge != null ? `${changeBadge(i.badge)}&nbsp;&nbsp;` : '') +
          (i.note ? e(i.note) : '') +
          `</div>`
        : ''),
  )

// A box saying nothing was recorded, with the comparison underneath.
export const emptyState = (title: string, note: string): string =>
  gap(
    28,
    table(
      `<tr><td style="padding:22px 24px;background:${COLOR.tile};border:1px dashed ${COLOR.line};border-radius:12px">` +
        `<div style="${text(17, COLOR.ink, 'font-weight:700')}">${e(title)}</div>` +
        `<div style="padding-top:6px;${text(14, COLOR.muted)}">${e(note)}</div>` +
        `</td></tr>`,
    ),
  )

export type Tile = { label: string; value: string; note?: string }

// Small figures side by side, with a 4% gutter between them.
export const tiles = (items: Tile[]): string =>
  gap(
    20,
    table(
      `<tr>` +
        items
          .map(
            (t, n) =>
              (n > 0 ? `<td width="4%" style="font-size:0;line-height:0">&nbsp;</td>` : '') +
              `<td valign="top" width="${Math.floor((100 - 4 * (items.length - 1)) / items.length)}%" style="padding:14px 16px;` +
              `background:${COLOR.tile};border:1px solid ${COLOR.line};border-radius:10px">` +
              `<div style="${text(12, COLOR.muted, 'font-weight:600')}">${e(t.label)}</div>` +
              `<div style="padding-top:2px;${text(20, COLOR.ink, `font-weight:800;${num}`)}">${e(t.value)}</div>` +
              (t.note ? `<div style="${text(12, COLOR.muted)}">${e(t.note)}</div>` : '') +
              `</td>`,
          )
          .join('') +
        `</tr>`,
    ),
  )

// Section title with a thin rule above it.
export const section = (title: string): string =>
  gap(
    32,
    `<div style="border-top:1px solid ${COLOR.line};padding-top:20px;` +
      `${text(12, COLOR.amberDark, 'font-weight:800;letter-spacing:0.08em;text-transform:uppercase')}">${e(title)}</div>`,
  )

// A horizontal bar, `pct` of the width filled with amber.
const bar = (pct: bigint): string => {
  const filled = Number(pct < 0n ? 0n : pct > 100n ? 100n : pct)
  const cell = (width: number, color: string) =>
    `<td width="${width}%" height="6" style="height:6px;font-size:0;line-height:0;background:${color}">&nbsp;</td>`
  return table(
    `<tr>${filled > 0 ? cell(filled, COLOR.amber) : ''}${filled < 100 ? cell(100 - filled, COLOR.track) : ''}</tr>`,
    'border-radius:3px;overflow:hidden',
  )
}

// Label and amount, with the share of the total as a bar underneath.
export const barRows = (rows: { label: string; value: string; pct: bigint }[]): string =>
  table(
    rows
      .map(
        (r) =>
          `<tr><td style="padding-top:14px">` +
          table(
            `<tr><td style="${text(14, COLOR.ink, 'font-weight:600')}">${e(r.label)}` +
              `<span style="${text(12, COLOR.muted, 'font-weight:400')}">&nbsp;&nbsp;${r.pct}%</span></td>` +
              `<td align="right" style="${text(14, COLOR.ink, `font-weight:700;${num}`)}">${e(r.value)}</td></tr>`,
          ) +
          `<div style="padding-top:6px">${bar(r.pct)}</div>` +
          `</td></tr>`,
      )
      .join(''),
  )

// Numbered list: rank, name with a note under it, amount on the right.
export const rankRows = (rows: { name: string; note: string; value: string }[]): string =>
  table(
    rows
      .map(
        (r, n) =>
          `<tr>` +
          `<td width="40" valign="top" style="width:40px;padding-top:14px">` +
          `<div style="width:28px;height:28px;border-radius:14px;background:${n === 0 ? COLOR.amber : COLOR.track};` +
          `text-align:center;${text(13, COLOR.ink, 'font-weight:800;line-height:28px')}">${n + 1}</div></td>` +
          `<td valign="top" style="padding-top:14px">` +
          `<div style="${text(14, COLOR.ink, 'font-weight:700')}">${e(r.name)}</div>` +
          `<div style="${text(12, COLOR.muted)}">${e(r.note)}</div></td>` +
          `<td align="right" valign="top" style="padding-top:18px;${text(14, COLOR.ink, `font-weight:700;${num}`)}">${e(r.value)}</td>` +
          `</tr>`,
      )
      .join(''),
  )

// Lines that need the owner's attention, each with an amber edge.
export const notices = (lines: string[]): string =>
  lines
    .map((l) =>
      gap(
        12,
        table(
          `<tr><td style="padding:12px 16px;background:${COLOR.amberSoft};border-left:4px solid ${COLOR.amber};` +
            `border-radius:6px;${text(14, COLOR.ink)}">${e(l)}</td></tr>`,
        ),
      ),
    )
    .join('')

// A neutral line of information on a light box.
export const infoLine = (line: string): string =>
  gap(
    16,
    table(
      `<tr><td style="padding:12px 16px;background:${COLOR.tile};border:1px solid ${COLOR.line};` +
        `border-radius:8px;${text(14, COLOR.ink)}">${e(line)}</td></tr>`,
    ),
  )

export const paragraph = (line: string): string =>
  gap(12, `<div style="${text(14, COLOR.ink)}">${e(line)}</div>`)

// A suggestion with a coloured tag, a title, a detail line and the explanation.
export const actionCard = (i: {
  tag: string
  strong: boolean
  title: string
  detail: string
  body: string
}): string =>
  gap(
    14,
    table(
      `<tr><td style="padding:16px 18px;border:1px solid ${COLOR.line};border-radius:10px;background:${COLOR.card}">` +
        `<span style="display:inline-block;padding:2px 9px;border-radius:999px;` +
        `background:${i.strong ? COLOR.amberSoft : COLOR.upBg};` +
        `${text(11, i.strong ? COLOR.amberDark : COLOR.upText, 'font-weight:800;letter-spacing:0.04em;text-transform:uppercase')}">${e(i.tag)}</span>` +
        `<div style="padding-top:8px;${text(15, COLOR.ink, 'font-weight:700')}">${e(i.title)}` +
        `<span style="${text(13, COLOR.muted, 'font-weight:400')}">&nbsp;·&nbsp;${e(i.detail)}</span></div>` +
        `<div style="padding-top:4px;${text(14, COLOR.ink)}">${e(i.body)}</div>` +
        `</td></tr>`,
    ),
  )

// "Label →" in amber dark.
export const textLink = (label: string, href: string): string =>
  gap(
    14,
    `<a href="${e(href)}" style="${text(14, COLOR.amberDark, 'font-weight:700;text-decoration:none')}">${e(label)}&nbsp;→</a>`,
  )

// The main call to action: amber button with an ink label (BRAND.md §5).
export const button = (label: string, href: string): string =>
  gap(
    32,
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>` +
      `<td bgcolor="${COLOR.amber}" style="border-radius:8px;background:${COLOR.amber}">` +
      `<a href="${e(href)}" style="display:inline-block;padding:13px 24px;border-radius:8px;` +
      `${text(15, COLOR.ink, 'font-weight:800;text-decoration:none')}">${e(label)}</a>` +
      `</td></tr></table>`,
  )

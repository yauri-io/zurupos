// The HTML shell shared by the report emails: paper background, a white card
// with the mark, a title and the blocks from blocks.ts, and a footer.
import { escapeHtml as e } from './escape.js'
import { COLOR, FONT } from './theme.js'
import type { EmailLocale } from './types.js'

export type LayoutInput = {
  locale: EmailLocale
  preheader: string // inbox preview line, hidden in the email itself
  eyebrow: string
  title: string
  subtitle: string
  logoUrl: string | null
  blocks: string[]
  footer: string[]
}

// The dashboard serves the mark at /logo-mark.png; emails point there.
export const logoUrlFor = (dashboardLink: string): string | null => {
  try {
    return new URL('logo-mark.png', dashboardLink).toString()
  } catch {
    return null
  }
}

const STYLE =
  `:root{color-scheme:light only;supported-color-schemes:light only}` +
  `body{margin:0;padding:0;background:${COLOR.paper}}` +
  `a{color:${COLOR.amberDark}}` +
  `@media (max-width:520px){.px{padding-left:20px!important;padding-right:20px!important}` +
  `.hero{font-size:30px!important}}`

export const renderLayout = (i: LayoutInput): string =>
  `<!doctype html><html lang="${i.locale}"><head><meta charset="utf-8">` +
  `<meta name="viewport" content="width=device-width,initial-scale=1">` +
  `<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only">` +
  `<title>${e(i.title)}</title><style>${STYLE}</style></head>` +
  `<body style="margin:0;padding:0;background:${COLOR.paper}">` +
  // Preheader: shown as the inbox preview, invisible when the email is open.
  `<div style="display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all">${e(i.preheader)}</div>` +
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${COLOR.paper}" ` +
  `style="background:${COLOR.paper}"><tr><td align="center" style="padding:28px 12px">` +
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" ` +
  `style="max-width:600px;border-collapse:separate">` +
  // Card
  `<tr><td bgcolor="${COLOR.card}" style="background:${COLOR.card};border:1px solid ${COLOR.line};` +
  `border-radius:14px;overflow:hidden">` +
  `<div style="height:5px;line-height:5px;font-size:0;background:${COLOR.amber}">&nbsp;</div>` +
  `<div class="px" style="padding:28px 32px 36px">` +
  // Header: mark, eyebrow, shop name, period.
  `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>` +
  (i.logoUrl
    ? `<td valign="middle" style="padding-right:12px"><img src="${e(i.logoUrl)}" width="36" height="36" alt="ZuruPOS" ` +
      `style="display:block;width:36px;height:36px;border:0"></td>`
    : '') +
  `<td valign="middle" style="font-family:${FONT};font-size:12px;line-height:1.3;color:${COLOR.amberDark};` +
  `font-weight:800;letter-spacing:0.08em;text-transform:uppercase">${e(i.eyebrow)}</td></tr></table>` +
  `<div style="padding-top:16px;font-family:${FONT};font-size:24px;line-height:1.25;color:${COLOR.ink};font-weight:800">` +
  `${e(i.title)}</div>` +
  `<div style="padding-top:2px;font-family:${FONT};font-size:14px;line-height:1.4;color:${COLOR.muted}">${e(i.subtitle)}</div>` +
  i.blocks.join('') +
  `</div></td></tr>` +
  // Footer
  `<tr><td align="center" style="padding:20px 24px 8px;font-family:${FONT};font-size:12px;line-height:1.6;color:${COLOR.muted}">` +
  i.footer
    .map((line, n) => (n === 0 ? `<strong style="color:${COLOR.ink}">${e(line)}</strong>` : e(line)))
    .join('<br>') +
  `</td></tr>` +
  `</table></td></tr></table></body></html>`

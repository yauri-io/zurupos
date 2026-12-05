// The menu as Markdown (D-097), served at /<slug>.md for AI agents and other
// tools that read text better than a page. The same data as the page, in the
// same order, with plain labels; nothing the page doesn't show. Pure.
import { formatIdr } from './format'
import { weekRows } from './hours'
import { translate, type Locale, type MessageKey } from './i18n'
import { instagramLink, whatsappLink } from './links'
import type { PublicItem, PublicMenu } from './types'

// Owner-typed text is shown as text: Markdown and HTML characters are escaped,
// and line breaks can't start a new block.
export const mdText = (text: string): string =>
  text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[\\`*_[\]<>#|~]/g, (c) => `\\${c}`)
    .replace(/^(\d+)\./, '$1\\.')
    .replace(/^-/, '\\-')

export const menuMarkdown = (menu: PublicMenu, canonicalUrl: string, locale: Locale): string => {
  const t = (key: MessageKey, params: Record<string, string> = {}) => translate(locale, key, params)
  const { shop } = menu
  const out: string[] = [`# ${mdText(t('title', { name: shop.name }))}`, '']
  if (shop.description) out.push(mdText(shop.description), '')

  const facts: string[] = []
  if (shop.address) facts.push(`- ${t('md_address')}: ${mdText(shop.address)}`)
  if (shop.maps_url) facts.push(`- ${t('open_map')}: <${shop.maps_url}>`)
  if (shop.whatsapp) facts.push(`- ${t('whatsapp')}: <${whatsappLink(shop.whatsapp)}>`)
  if (shop.instagram) facts.push(`- ${t('instagram')}: <${instagramLink(shop.instagram)}>`)
  facts.push(`- ${t('md_page')}: <${canonicalUrl}>`)
  out.push(...facts, '')

  if (shop.hours.length) {
    out.push(`## ${t('hours')}`, '')
    for (const row of weekRows(shop.hours, locale)) out.push(`- ${row.day}: ${row.range}`)
    out.push('')
  }

  const line = (item: PublicItem, badge: boolean) => {
    const marks = [
      item.sold_out ? t('sold_out') : null,
      badge && item.recommended ? t('recommended') : null,
    ].filter((m): m is string => m !== null)
    const head = `- ${mdText(item.name)}: ${formatIdr(item.price)}${marks.length ? ` (${marks.join(', ')})` : ''}`
    if (!badge) return head
    // Modifiers (D-098), once per item: in its category, not in Rekomendasi.
    const groups = item.modifiers.map(
      (g) =>
        `  - ${mdText(g.name)}: ${g.options
          .map((o) => `${mdText(o.name)}${o.price_delta > 0 ? ` (+${formatIdr(o.price_delta)})` : ''}`)
          .join(', ')}`,
    )
    return [head, ...groups].join('\n')
  }
  const byId = new Map(menu.categories.flatMap((c) => c.items.map((i) => [i.id, i] as const)))
  const recommended = menu.recommended.map((id) => byId.get(id)).filter((i): i is PublicItem => !!i)
  if (recommended.length) {
    out.push(`## ${t('recommended')}`, '', ...recommended.map((i) => line(i, false)), '')
  }
  for (const c of menu.categories) {
    out.push(`## ${mdText(c.name)}`, '', ...c.items.map((i) => line(i, true)), '')
  }

  const note = shop.price_note
  const parts = note
    ? [note.tax_name, note.service_charge ? t('service_charge') : null].filter((p): p is string => !!p)
    : []
  out.push('---', '')
  if (parts.length) out.push(t('price_note', { parts: parts.join(` ${t('and')} `) }))
  out.push(t('md_currency'), t('md_view_only'), '')
  return out.join('\n')
}

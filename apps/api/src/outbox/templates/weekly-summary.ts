// Weekly summary email (SPEC §12.6, D-074): the week against the one before, the
// busy-hours insight (§12.4) and up to 3 menu actions (§12.5).
import { actionCard, button, hero, infoLine, notices, paragraph, section, textLink, tiles } from './blocks.js'
import { formatIdr, formatPct, formatSpan, hourSpan, weekdayName } from './format.js'
import { logoUrlFor, renderLayout } from './layout.js'
import type { EmailLocale, RenderedEmail } from './types.js'

export type MenuAction =
  | { kind: 'naikkan_harga'; name: string; category: string; increase: bigint; extra30d: bigint }
  | { kind: 'promosikan'; name: string; category: string }

export type WeeklySummaryInput = {
  locale: EmailLocale
  shopName: string
  from: string // Monday
  to: string // Sunday
  links: { home: string; heatmap: string; menu: string }
  orders: bigint
  netSales: bigint
  prevOrders: bigint
  prevNetSales: bigint
  changePct: bigint | null // null when the week before had no net sales
  busy: {
    busiest: { weekday: number; hour: number }
    quietest: { weekday: number; hour: number }
    ratio: bigint | null
  } | null
  actions: MenuAction[]
  incompleteCategories: string[]
  // Online menu views in the week, only while the menu is published (O3).
  menuViews?: { qr: number; link: number } | null
}

const COPY = {
  id: {
    subject: (span: string, net: string) => `[ZuruPOS] Ringkasan minggu ${span}: ${net}`,
    title: (shop: string, span: string) => `Ringkasan mingguan ${shop}, ${span}`,
    week: (net: string, n: string) => `Penjualan bersih: ${net} dari ${n} pesanan`,
    vs: (pct: string) => `${pct} dibanding minggu sebelumnya`,
    prev: (net: string, n: string) => `Minggu sebelumnya: ${net} dari ${n} pesanan`,
    noPrev: 'Minggu sebelumnya tidak ada transaksi.',
    views: (n: number, qr: number, link: number) =>
      `Menu online dibuka ±${n} kali (${qr} lewat QR, ${link} lewat link).`,
    busyTitle: 'Jam ramai (4 minggu terakhir)',
    busy: (b: string, q: string) => `Paling ramai ${b}, paling sepi ${q}.`,
    busyRatio: (b: string, q: string, r: string) => `${b} rata-rata ${r}× lebih ramai daripada ${q}.`,
    menuTitle: 'Saran menu (4 minggu terakhir)',
    raise: (name: string, cat: string, inc: string, extra: string) =>
      `${name} (${cat}): laris tapi untungnya kecil. Jika harga naik ${inc} dan jumlah terjual tetap, ±${extra} lebih banyak per 30 hari.`,
    promote: (name: string, cat: string) =>
      `${name} (${cat}): untungnya besar tapi kurang laris. Tawarkan ke pembeli atau taruh di tempat yang terlihat.`,
    incomplete: (cats: string) =>
      `HPP belum lengkap di kategori ${cats}, jadi Evaluasi menu belum bisa dipakai di sana. Lengkapi resep dan biaya bahannya.`,
    ctaHome: 'Buka dashboard',
    ctaHeatmap: 'Lihat Jam ramai',
    ctaMenu: 'Lihat Evaluasi menu',
    footer: 'Email ini bisa dimatikan di Pengaturan → Peringatan & perangkat.',
    eyebrow: 'Ringkasan mingguan',
    signature: 'Dicatat oleh Zuru',
    net: 'Penjualan bersih',
    vsCaption: 'dibanding minggu sebelumnya',
    orders: 'Pesanan',
    prevTile: 'Minggu sebelumnya',
    prevOrders: (n: string) => `${n} pesanan`,
    prevNone: 'tidak ada transaksi',
    busiest: 'Paling ramai',
    quietest: 'Paling sepi',
    tagRaise: 'Naikkan harga',
    tagPromote: 'Promosikan',
    raiseBody: (inc: string, extra: string) =>
      `Laris tapi untungnya kecil. Jika harga naik ${inc} dan jumlah terjual tetap, ±${extra} lebih banyak per 30 hari.`,
    promoteBody: 'Untungnya besar tapi kurang laris. Tawarkan ke pembeli atau taruh di tempat yang terlihat.',
  },
  en: {
    subject: (span: string, net: string) => `[ZuruPOS] Week ${span}: ${net}`,
    title: (shop: string, span: string) => `${shop} weekly summary, ${span}`,
    week: (net: string, n: string) => `Net sales: ${net} from ${n} orders`,
    vs: (pct: string) => `${pct} on the week before`,
    prev: (net: string, n: string) => `Week before: ${net} from ${n} orders`,
    noPrev: 'No sales the week before.',
    views: (n: number, qr: number, link: number) =>
      `Online menu opened about ${n} times (${qr} by QR code, ${link} by link).`,
    busyTitle: 'Busy hours (last 4 weeks)',
    busy: (b: string, q: string) => `Busiest ${b}, quietest ${q}.`,
    busyRatio: (b: string, q: string, r: string) => `${b} is on average ${r}× busier than ${q}.`,
    menuTitle: 'Menu suggestions (last 4 weeks)',
    raise: (name: string, cat: string, inc: string, extra: string) =>
      `${name} (${cat}): sells well but earns little. If the price goes up ${inc} and the number sold stays the same, about ${extra} more per 30 days.`,
    promote: (name: string, cat: string) =>
      `${name} (${cat}): high margin but doesn't sell much. Suggest it to customers or give it a visible spot.`,
    incomplete: (cats: string) =>
      `Costs are incomplete in ${cats}, so Menu review can't be used there yet. Complete the recipes and ingredient costs.`,
    ctaHome: 'Open the dashboard',
    ctaHeatmap: 'See Busy hours',
    ctaMenu: 'See Menu review',
    footer: 'You can turn this email off in Settings → Alerts & device.',
    eyebrow: 'Weekly summary',
    signature: 'Recorded by Zuru',
    net: 'Net sales',
    vsCaption: 'on the week before',
    orders: 'Orders',
    prevTile: 'Week before',
    prevOrders: (n: string) => `${n} orders`,
    prevNone: 'no sales',
    busiest: 'Busiest',
    quietest: 'Quietest',
    tagRaise: 'Raise the price',
    tagPromote: 'Promote',
    raiseBody: (inc: string, extra: string) =>
      `Sells well but earns little. If the price goes up ${inc} and the number sold stays the same, about ${extra} more per 30 days.`,
    promoteBody: "High margin but doesn't sell much. Suggest it to customers or give it a visible spot.",
  },
}

export const renderWeeklySummary = (i: WeeklySummaryInput): RenderedEmail => {
  const c = COPY[i.locale]
  const span = formatSpan(i.from, i.to, i.locale)
  const where = (p: { weekday: number; hour: number }) =>
    `${weekdayName(p.weekday, i.locale)} ${hourSpan(p.hour, i.locale)}`

  const blocks: { heading?: string; lines: string[]; link?: [string, string] }[] = [
    {
      lines: [
        c.week(formatIdr(i.netSales), String(i.orders)),
        ...(i.changePct !== null ? [c.vs(formatPct(i.changePct))] : []),
        i.prevOrders > 0n ? c.prev(formatIdr(i.prevNetSales), String(i.prevOrders)) : c.noPrev,
        ...(i.menuViews
          ? [c.views(i.menuViews.qr + i.menuViews.link, i.menuViews.qr, i.menuViews.link)]
          : []),
      ],
    },
  ]
  if (i.busy) {
    const b = where(i.busy.busiest)
    const q = where(i.busy.quietest)
    blocks.push({
      heading: c.busyTitle,
      lines: [i.busy.ratio !== null ? c.busyRatio(b, q, String(i.busy.ratio)) : c.busy(b, q)],
      link: [c.ctaHeatmap, i.links.heatmap],
    })
  }
  const menuLines = [
    ...i.actions.map((a) =>
      a.kind === 'naikkan_harga'
        ? c.raise(a.name, a.category, formatIdr(a.increase), formatIdr(a.extra30d))
        : c.promote(a.name, a.category),
    ),
    ...(i.incompleteCategories.length > 0 ? [c.incomplete(i.incompleteCategories.join(', '))] : []),
  ]
  if (menuLines.length > 0) {
    blocks.push({ heading: c.menuTitle, lines: menuLines, link: [c.ctaMenu, i.links.menu] })
  }

  const title = c.title(i.shopName, span)
  const text =
    `${title}\n\n` +
    blocks
      .map(
        (b) =>
          (b.heading ? `${b.heading}\n` : '') +
          b.lines.map((l) => (b.heading ? `- ${l}` : l)).join('\n') +
          (b.link ? `\n${b.link[0]}: ${b.link[1]}` : ''),
      )
      .join('\n\n') +
    `\n\n${c.ctaHome}: ${i.links.home}\n\n${c.footer}\n`
  // HTML version (layout.ts, blocks.ts).
  const html = renderLayout({
    locale: i.locale,
    preheader: [
      c.week(formatIdr(i.netSales), String(i.orders)),
      ...(i.changePct !== null ? [c.vs(formatPct(i.changePct))] : []),
    ].join(' · '),
    eyebrow: c.eyebrow,
    title: i.shopName,
    subtitle: span,
    logoUrl: logoUrlFor(i.links.home),
    blocks: [
      hero({
        label: c.net,
        value: formatIdr(i.netSales),
        badge: i.changePct,
        ...(i.changePct !== null ? { note: c.vsCaption } : {}),
      }),
      tiles([
        { label: c.orders, value: String(i.orders) },
        i.prevOrders > 0n
          ? { label: c.prevTile, value: formatIdr(i.prevNetSales), note: c.prevOrders(String(i.prevOrders)) }
          : { label: c.prevTile, value: '—', note: c.prevNone },
      ]),
      ...(i.menuViews
        ? [infoLine(c.views(i.menuViews.qr + i.menuViews.link, i.menuViews.qr, i.menuViews.link))]
        : []),
      ...(i.busy
        ? [
            section(c.busyTitle),
            tiles([
              {
                label: c.busiest,
                value: weekdayName(i.busy.busiest.weekday, i.locale),
                note: hourSpan(i.busy.busiest.hour, i.locale),
              },
              {
                label: c.quietest,
                value: weekdayName(i.busy.quietest.weekday, i.locale),
                note: hourSpan(i.busy.quietest.hour, i.locale),
              },
            ]),
            ...(i.busy.ratio !== null
              ? [paragraph(c.busyRatio(where(i.busy.busiest), where(i.busy.quietest), String(i.busy.ratio)))]
              : []),
            textLink(c.ctaHeatmap, i.links.heatmap),
          ]
        : []),
      ...(menuLines.length > 0
        ? [
            section(c.menuTitle),
            ...i.actions.map((a) =>
              a.kind === 'naikkan_harga'
                ? actionCard({
                    tag: c.tagRaise,
                    strong: true,
                    title: a.name,
                    detail: a.category,
                    body: c.raiseBody(formatIdr(a.increase), formatIdr(a.extra30d)),
                  })
                : actionCard({
                    tag: c.tagPromote,
                    strong: false,
                    title: a.name,
                    detail: a.category,
                    body: c.promoteBody,
                  }),
            ),
            ...(i.incompleteCategories.length > 0
              ? [notices([c.incomplete(i.incompleteCategories.join(', '))])]
              : []),
            textLink(c.ctaMenu, i.links.menu),
          ]
        : []),
      button(c.ctaHome, i.links.home),
    ],
    footer: [c.signature, c.footer],
  })
  return { subject: c.subject(span, formatIdr(i.netSales)), text, html }
}

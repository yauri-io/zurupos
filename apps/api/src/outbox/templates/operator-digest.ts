// The operator's digests (SPEC §19.8): daily when there is something to act
// on, weekly with the Ringkasan numbers. To OPERATOR_EMAIL, in Bahasa.
import { formatIdr } from './format.js'
import { button, paragraph } from './blocks.js'
import { logoUrlFor, renderLayout } from './layout.js'
import type { RenderedEmail } from './types.js'

export type DigestInput = {
  kind: 'daily' | 'weekly'
  day: string
  link: string
  counts: Record<string, number>
  paidThisMonth: { shops: number; rupiah: number }
  claimsWaiting: number
  pausingTomorrow: string[]
  dueForDeletion: string[]
  goneQuiet: string[]
}

const STATUS_LABEL: Record<string, string> = {
  trial: 'Masa uji',
  active: 'Aktif',
  free: 'Gratis',
  past_due: 'Belum dibayar',
  paused: 'Dijeda',
  ended: 'Berakhir',
}

// Daily: only when one of these is non-empty.
export const digestHasWork = (i: DigestInput): boolean =>
  i.claimsWaiting > 0 || i.pausingTomorrow.length > 0 || i.dueForDeletion.length > 0 || i.goneQuiet.length > 0

export const renderOperatorDigest = (i: DigestInput): RenderedEmail => {
  const list = (title: string, names: string[]) => (names.length ? [`${title}: ${names.join(', ')}`] : [])
  const work = [
    ...(i.claimsWaiting > 0 ? [`Klaim menunggu: ${i.claimsWaiting}`] : []),
    ...list('Dijeda besok', i.pausingTomorrow),
    ...list('Siap dihapus', i.dueForDeletion),
    ...list('Sepi', i.goneQuiet),
  ]
  const numbers = [
    Object.entries(STATUS_LABEL)
      .map(([k, label]) => `${label} ${i.counts[k] ?? 0}`)
      .join(' · '),
    `Dibayar bulan ini: ${i.paidThisMonth.shops} toko, ${formatIdr(BigInt(i.paidThisMonth.rupiah))}`,
  ]
  const lines = i.kind === 'weekly' ? [...numbers, ...work] : work
  const title = i.kind === 'weekly' ? `Ringkasan minggu ini (${i.day})` : `Perlu ditindak (${i.day})`
  const subject = `[ZuruPOS Ops] ${title}`
  const text = `${title}\n\n${lines.join('\n')}\n\n${i.link}\n`
  const html = renderLayout({
    locale: 'id',
    preheader: lines[0] ?? title,
    eyebrow: 'Operator',
    title,
    subtitle: 'ZuruPOS',
    logoUrl: logoUrlFor(i.link),
    blocks: [...lines.map(paragraph), button('Buka konsol', i.link)],
    footer: ['ZuruPOS Ops'],
  })
  return { subject, text, html }
}

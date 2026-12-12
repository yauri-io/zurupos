// A pre-filled invite to the shop's owner (SPEC §20.7): the signup link, the
// trial, and when the link stops working. Bahasa only: the owner has no
// account, so no locale yet.
import { button, infoLine, paragraph } from './blocks.js'
import { formatLongDateTime } from './format.js'
import { logoUrlFor, renderLayout } from './layout.js'
import type { RenderedEmail } from './types.js'

export type SignupInviteInput = {
  ownerName: string
  shopName: string
  trialDays: number
  link: string
  expiresAt: Date
}

// The pilot's shops are all in Indonesia's western zone; the date is only a hint.
const TIMEZONE = 'Asia/Jakarta'

export const renderSignupInvite = (i: SignupInviteInput): RenderedEmail => {
  const until = formatLongDateTime(i.expiresAt, TIMEZONE, 'id')
  const subject = `[ZuruPOS] Undangan untuk ${i.shopName}`
  const title = 'Kedai Anda siap didaftarkan'
  const lines = [
    `Halo ${i.ownerName},`,
    `Tim Zuru sudah menyiapkan pendaftaran ${i.shopName} di ZuruPOS. Nama kedai dan email Anda sudah terisi; Anda tinggal membuat kata sandi dan PIN.`,
    `Uji coba gratis ${i.trialDays} hari, tanpa kartu kredit.`,
  ]
  const info = `Tautan ini hanya bisa dipakai sekali dan berlaku sampai ${until} WIB.`
  const cta = 'Daftarkan kedai'
  const footer = 'Email ini dikirim atas permintaan tim Zuru. Abaikan jika Anda tidak merasa memintanya.'
  const text = `${title}\n\n${lines.join('\n\n')}\n\n${info}\n\n${cta}: ${i.link}\n\n${footer}\n`
  const html = renderLayout({
    locale: 'id',
    preheader: lines[1] ?? title,
    eyebrow: 'Undangan ZuruPOS',
    title,
    subtitle: i.shopName,
    logoUrl: logoUrlFor(i.link),
    blocks: [...lines.map(paragraph), infoLine(info), button(cta, i.link)],
    footer: ['ZuruPOS', footer],
  })
  return { subject, text, html }
}

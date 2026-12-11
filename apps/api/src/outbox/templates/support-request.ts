// The operator asks the owner for support access or more time (SPEC §20.2,
// D-105). Only the owner can grant it; the email says plainly what Zuru support
// can and can't do while it's on (§20.1 #4).
import { button, infoLine, paragraph } from './blocks.js'
import { formatLongDateTime } from './format.js'
import { logoUrlFor, renderLayout } from './layout.js'
import type { EmailLocale, RenderedEmail } from './types.js'

export type SupportRequestInput = {
  locale: EmailLocale
  shopName: string
  // The settings card on the dashboard.
  link: string
  // Set when access is on and the operator asks for more time.
  activeUntil: Date | null
  timezone: string
}

const CAN = {
  id: 'Yang bisa dilakukan tim Zuru: menyiapkan menu, harga, pilihan (modifier), resep, bahan dan stok, serta foto dan tampilan item di menu online.',
  en: 'What the Zuru team can do: set up the menu, prices, modifiers, recipes, ingredients and stock, and items on the online menu.',
}
const CANNOT = {
  id: 'Yang tidak bisa: membuat atau membatalkan pesanan, melihat penjualan, laporan atau HPP, mengatur staf, perangkat dan pengaturan kedai, atau langganan.',
  en: "What it can't: take or void orders, see sales, reports or costs, manage staff, devices or shop settings, or the subscription.",
}

export const renderSupportRequest = (i: SupportRequestInput): RenderedEmail => {
  const id = i.locale === 'id'
  const extend = i.activeUntil !== null
  const until = i.activeUntil ? formatLongDateTime(i.activeUntil, i.timezone, i.locale) : ''
  const subject = extend
    ? id
      ? `[ZuruPOS] Tim Zuru minta perpanjangan akses bantuan untuk ${i.shopName}`
      : `[ZuruPOS] The Zuru team asks for more time helping ${i.shopName}`
    : id
      ? `[ZuruPOS] Tim Zuru minta akses bantuan untuk ${i.shopName}`
      : `[ZuruPOS] The Zuru team asks for access to help ${i.shopName}`
  const title = extend
    ? id
      ? 'Minta perpanjangan akses bantuan'
      : 'Request for more time'
    : id
      ? 'Minta akses bantuan'
      : 'Request for support access'
  const lines = [
    extend
      ? id
        ? `Akses bantuan Zuru untuk ${i.shopName} aktif sampai ${until}. Tim Zuru minta waktu tambahan untuk menyelesaikan penyiapan kedai.`
        : `Zuru support access to ${i.shopName} is on until ${until}. The Zuru team asks for more time to finish setting up the shop.`
      : id
        ? `Tim Zuru minta izin masuk ke dasbor ${i.shopName} untuk membantu menyiapkan kedai.`
        : `The Zuru team asks to enter ${i.shopName}'s dashboard to help set up the shop.`,
    id ? CAN.id : CAN.en,
    id ? CANNOT.id : CANNOT.en,
    id
      ? 'Hanya Anda yang bisa memberi atau memperpanjang akses, untuk waktu yang Anda pilih. Anda bisa mematikannya kapan saja, dan setiap perubahan tercatat di Riwayat perubahan.'
      : 'Only you can grant or extend it, for as long as you choose. You can turn it off at any time, and every change shows in the change history.',
  ]
  const cta = extend ? (id ? 'Perpanjang akses' : 'Extend access') : id ? 'Beri akses' : 'Grant access'
  const info = id
    ? 'Abaikan email ini jika Anda tidak ingin dibantu. Tanpa izin Anda, tim Zuru tidak bisa masuk.'
    : "Ignore this email if you don't want help. Without your permission, the Zuru team can't get in."
  const footer = id
    ? 'Email ini dikirim ke pemilik kedai atas permintaan tim Zuru.'
    : 'This email goes to the shop owner at the Zuru team’s request.'
  const text = `${title}\n\n${lines.join('\n\n')}\n\n${info}\n\n${cta}: ${i.link}\n\n${footer}\n`
  const html = renderLayout({
    locale: i.locale,
    preheader: lines[0] ?? title,
    eyebrow: id ? 'Bantuan Zuru' : 'Zuru support',
    title,
    subtitle: i.shopName,
    logoUrl: logoUrlFor(i.link),
    blocks: [...lines.map(paragraph), infoLine(info), button(cta, i.link)],
    footer: ['ZuruPOS', footer],
  })
  return { subject, text, html }
}

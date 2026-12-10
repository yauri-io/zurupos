// Emails to the owner from the operator's actions (SPEC §19.7, §19.8, D-104):
// a payment recorded with its kuitansi, a rejected transfer report, a pause, an
// end, a free period. Rendered in the operator's transaction, like every email.
import { button, infoLine, paragraph } from './blocks.js'
import { formatIdr, formatLongDay } from './format.js'
import { logoUrlFor, renderLayout } from './layout.js'
import type { EmailLocale, RenderedEmail } from './types.js'

export type BillingNotice =
  | {
      kind: 'payment_recorded'
      receiptNumber: string
      amount: bigint
      months: number
      paidOn: string
      paidUntil: string
      issuedOn: string
      issuer: { name: string; address: string | null }
      referenceCode: string
    }
  | { kind: 'claim_rejected'; reason: string }
  | { kind: 'paused'; reason: string }
  | { kind: 'ended'; deleteAfter: string; reason: string | null }
  | { kind: 'free_started'; freeUntil: string | null; reason: string }

export type BillingNoticeInput = {
  locale: EmailLocale
  shopName: string
  link: string
  notice: BillingNotice
}

type Lines = { subject: string; title: string; lines: string[]; info?: string }

const copy = (locale: EmailLocale, shop: string, n: BillingNotice, day: (d: string) => string): Lines => {
  const id = locale === 'id'
  switch (n.kind) {
    case 'payment_recorded': {
      const receipt = id
        ? [
            `Kuitansi ${n.receiptNumber}, ${day(n.issuedOn)}`,
            `Diterima dari: ${shop} (${n.referenceCode})`,
            `Untuk: langganan ZuruPOS ${n.months} bulan, sampai ${day(n.paidUntil)}`,
            `Jumlah: ${formatIdr(n.amount)}, ditransfer ${day(n.paidOn)}`,
            `Penerima: ${n.issuer.name}${n.issuer.address ? `, ${n.issuer.address}` : ''}`,
          ]
        : [
            `Receipt ${n.receiptNumber}, ${day(n.issuedOn)}`,
            `Received from: ${shop} (${n.referenceCode})`,
            `For: ZuruPOS subscription, ${n.months} months, until ${day(n.paidUntil)}`,
            `Amount: ${formatIdr(n.amount)}, transferred ${day(n.paidOn)}`,
            `Received by: ${n.issuer.name}${n.issuer.address ? `, ${n.issuer.address}` : ''}`,
          ]
      return {
        subject: id
          ? `[ZuruPOS] Pembayaran diterima: ${n.receiptNumber}`
          : `[ZuruPOS] Payment received: ${n.receiptNumber}`,
        title: id ? 'Terima kasih, pembayaran diterima' : 'Thank you, payment received',
        lines: [
          id
            ? `Langganan ${shop} aktif sampai ${day(n.paidUntil)}.`
            : `${shop}'s subscription is active until ${day(n.paidUntil)}.`,
          ...receipt,
        ],
        info: id ? 'Kuitansi ini bukan faktur pajak.' : 'This receipt is not a tax invoice.',
      }
    }
    case 'claim_rejected':
      return {
        subject: id
          ? `[ZuruPOS] Laporan transfer ${shop} belum bisa dicocokkan`
          : `[ZuruPOS] We couldn't match ${shop}'s transfer`,
        title: id ? 'Laporan transfer ditolak' : 'Transfer report rejected',
        lines: [
          id ? `Alasan: ${n.reason}` : `Reason: ${n.reason}`,
          id
            ? 'Periksa lagi detail transfer, lalu kirim laporan baru di halaman Langganan, atau balas lewat WhatsApp.'
            : 'Please check the transfer details and send a new report on the Subscription page, or reply on WhatsApp.',
        ],
      }
    case 'paused':
      return {
        subject: id ? `[ZuruPOS] Layanan ${shop} dijeda` : `[ZuruPOS] ${shop}'s service is paused`,
        title: id ? 'Layanan dijeda' : 'Service paused',
        lines: [
          id ? `Alasan: ${n.reason}` : `Reason: ${n.reason}`,
          id
            ? 'Staf tidak bisa masuk di kasir dan perangkat baru tidak bisa dipasang. Dasbor dan laporan tetap bisa dibuka.'
            : "Staff can't sign in on the till and new devices can't be paired. The dashboard and reports still work.",
        ],
      }
    case 'ended':
      return {
        subject: id ? `[ZuruPOS] Langganan ${shop} berakhir` : `[ZuruPOS] ${shop}'s subscription has ended`,
        title: id ? 'Langganan berakhir' : 'Subscription ended',
        lines: [
          ...(n.reason ? [id ? `Alasan: ${n.reason}` : `Reason: ${n.reason}`] : []),
          id
            ? `Data kedai akan dihapus setelah ${day(n.deleteAfter)}. Bayar sebelum itu untuk mengaktifkan lagi, atau minta salinan data lewat halaman Langganan.`
            : `The shop's data will be deleted after ${day(n.deleteAfter)}. Pay before then to turn it back on, or ask for a copy of the data on the Subscription page.`,
        ],
      }
    case 'free_started':
      return {
        subject: id
          ? `[ZuruPOS] ${shop} memakai ZuruPOS gratis`
          : `[ZuruPOS] ${shop} now uses ZuruPOS for free`,
        title: id ? 'Gratis untuk kedai Anda' : 'Free for your shop',
        lines: [
          n.freeUntil
            ? id
              ? `${shop} memakai ZuruPOS gratis sampai ${day(n.freeUntil)}.`
              : `${shop} uses ZuruPOS for free until ${day(n.freeUntil)}.`
            : id
              ? `${shop} memakai ZuruPOS gratis.`
              : `${shop} uses ZuruPOS for free.`,
          n.reason,
        ],
      }
  }
}

export const renderBillingNotice = (i: BillingNoticeInput): RenderedEmail => {
  const c = copy(i.locale, i.shopName, i.notice, (d) => formatLongDay(d, i.locale))
  const cta = i.locale === 'id' ? 'Buka Langganan' : 'Open Subscription'
  const footer =
    i.locale === 'id'
      ? 'Email ini dikirim ke pemilik kedai tentang langganan ZuruPOS.'
      : 'This email goes to the shop owner about the ZuruPOS subscription.'
  const text = `${c.title}\n\n${c.lines.join('\n')}\n${c.info ? `\n${c.info}\n` : ''}\n${cta}: ${i.link}\n\n${footer}\n`
  const html = renderLayout({
    locale: i.locale,
    preheader: c.lines[0] ?? c.title,
    eyebrow: i.locale === 'id' ? 'Langganan' : 'Subscription',
    title: c.title,
    subtitle: i.shopName,
    logoUrl: logoUrlFor(i.link),
    blocks: [...c.lines.map(paragraph), ...(c.info ? [infoLine(c.info)] : []), button(cta, i.link)],
    footer: ['ZuruPOS', footer],
  })
  return { subject: c.subject, text, html }
}

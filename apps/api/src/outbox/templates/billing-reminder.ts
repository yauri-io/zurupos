// Billing reminders to the owner (SPEC §19.7, D-103): plain Bahasa (or English
// for an owner who chose it), one call to action, the dates that matter.
// Rendered at enqueue in the shop's transaction, like every email (§10).
import type { ReminderKind } from '../../domain/billing-reminders.js'
import { addDays, daysBetween } from '../../domain/subscription-status.js'
import { button, infoLine, paragraph } from './blocks.js'
import { formatIdr, formatLongDay } from './format.js'
import { logoUrlFor, renderLayout } from './layout.js'
import type { EmailLocale, RenderedEmail } from './types.js'

export type BillingReminderInput = {
  locale: EmailLocale
  kind: ReminderKind
  shopName: string
  // Business dates (YYYY-MM-DD).
  today: string
  coverageEnd: string
  pauseFrom: string
  endsFrom: string
  deleteAfter: string
  referenceCode: string
  monthlyPrice: bigint
  // The dashboard's Langganan page.
  link: string
}

type Copy = {
  eyebrow: string
  cta: string
  reference: (code: string) => string
  footer: string
  subject: Record<ReminderKind, (shop: string, days: number) => string>
  title: Record<ReminderKind, (days: number) => string>
  body: Record<ReminderKind, (d: Dates) => string[]>
}
type Dates = {
  days: number
  coverageEnd: string
  lastBeforePause: string
  pauseFrom: string
  lastBeforeEnd: string
  deleteAfter: string
  price: string
}

const COPY: Record<EmailLocale, Copy> = {
  id: {
    eyebrow: 'Langganan',
    cta: 'Buka Langganan',
    reference: (code) => `Tulis kode ${code} di berita transfer, lalu laporkan lewat Saya sudah transfer.`,
    footer: 'Email ini dikirim ke pemilik kedai tentang langganan ZuruPOS.',
    subject: {
      trial_ending: (shop, n) => `[ZuruPOS] Masa uji ${shop} berakhir dalam ${n} hari`,
      coverage_ending: (shop, n) => `[ZuruPOS] Langganan ${shop} berakhir dalam ${n} hari`,
      coverage_ends_today: (shop) => `[ZuruPOS] Langganan ${shop} berakhir hari ini`,
      past_due_1: (shop) => `[ZuruPOS] Langganan ${shop} belum dibayar`,
      past_due_7: (shop) => `[ZuruPOS] Langganan ${shop} belum dibayar: segera dijeda`,
      paused: (shop) => `[ZuruPOS] Layanan ${shop} dijeda`,
      ended: (shop) => `[ZuruPOS] Langganan ${shop} berakhir`,
    },
    title: {
      trial_ending: (n) => `Masa uji tinggal ${n} hari`,
      coverage_ending: (n) => `Langganan tinggal ${n} hari`,
      coverage_ends_today: () => 'Langganan berakhir hari ini',
      past_due_1: () => 'Langganan belum dibayar',
      past_due_7: () => 'Segera dijeda',
      paused: () => 'Layanan dijeda',
      ended: () => 'Langganan berakhir',
    },
    body: {
      trial_ending: (d) => [
        `Masa uji gratis berakhir ${d.coverageEnd}. Supaya kasir tetap jalan, bayar langganan ${d.price} per bulan lewat transfer bank atau QRIS.`,
      ],
      coverage_ending: (d) => [
        `Langganan dibayar sampai ${d.coverageEnd}. Bayar bulan berikutnya ${d.price} supaya kasir tetap jalan.`,
      ],
      coverage_ends_today: (d) => [
        `Hari ini hari terakhir langganan. Bayar ${d.price} untuk bulan berikutnya; masa bayar baru dimulai besok, jadi tanggal tagihan tetap sama.`,
      ],
      past_due_1: (d) => [
        `Langganan berakhir ${d.coverageEnd} dan belum dibayar. Kasir tetap jalan sampai ${d.lastBeforePause}.`,
        `Mulai ${d.pauseFrom}, staf tidak bisa masuk di kasir sampai langganan dibayar. Pesanan yang sedang berjalan tidak terganggu.`,
      ],
      past_due_7: (d) => [
        `Langganan belum dibayar. Tinggal ${d.days} hari: mulai ${d.pauseFrom}, staf tidak bisa masuk di kasir sampai dibayar.`,
      ],
      paused: (d) => [
        'Mulai hari ini staf tidak bisa masuk di kasir dan perangkat baru tidak bisa dipasang. Dasbor dan laporan tetap bisa dibuka.',
        `Bayar untuk melanjutkan. Jika belum dibayar sampai ${d.lastBeforeEnd}, langganan berakhir.`,
      ],
      ended: (d) => [
        `Langganan berakhir. Data kedai akan dihapus setelah ${d.deleteAfter}.`,
        'Bayar sebelum itu untuk mengaktifkan lagi, atau minta salinan data lewat halaman Langganan.',
      ],
    },
  },
  en: {
    eyebrow: 'Subscription',
    cta: 'Open Subscription',
    reference: (code) => `Write ${code} in the transfer note, then report it with I have transferred.`,
    footer: 'This email goes to the shop owner about the ZuruPOS subscription.',
    subject: {
      trial_ending: (shop, n) => `[ZuruPOS] ${shop}'s trial ends in ${n} days`,
      coverage_ending: (shop, n) => `[ZuruPOS] ${shop}'s subscription ends in ${n} days`,
      coverage_ends_today: (shop) => `[ZuruPOS] ${shop}'s subscription ends today`,
      past_due_1: (shop) => `[ZuruPOS] ${shop}'s subscription is unpaid`,
      past_due_7: (shop) => `[ZuruPOS] ${shop}'s subscription is unpaid: pausing soon`,
      paused: (shop) => `[ZuruPOS] ${shop}'s service is paused`,
      ended: (shop) => `[ZuruPOS] ${shop}'s subscription has ended`,
    },
    title: {
      trial_ending: (n) => `${n} days of trial left`,
      coverage_ending: (n) => `${n} days of subscription left`,
      coverage_ends_today: () => 'Your subscription ends today',
      past_due_1: () => 'Subscription unpaid',
      past_due_7: () => 'Pausing soon',
      paused: () => 'Service paused',
      ended: () => 'Subscription ended',
    },
    body: {
      trial_ending: (d) => [
        `The free trial ends on ${d.coverageEnd}. To keep the till running, pay ${d.price} a month by bank transfer or QRIS.`,
      ],
      coverage_ending: (d) => [
        `You've paid until ${d.coverageEnd}. Pay ${d.price} for the next month to keep the till running.`,
      ],
      coverage_ends_today: (d) => [
        `Today is the last day of your subscription. Pay ${d.price} for the next month; it starts tomorrow, so your billing date stays the same.`,
      ],
      past_due_1: (d) => [
        `Your subscription ended on ${d.coverageEnd} and is unpaid. The till keeps working until ${d.lastBeforePause}.`,
        `From ${d.pauseFrom}, staff can't sign in on the till until it is paid. Orders in progress are never interrupted.`,
      ],
      past_due_7: (d) => [
        `Still unpaid. ${d.days} days left: from ${d.pauseFrom}, staff can't sign in on the till until it is paid.`,
      ],
      paused: (d) => [
        "From today staff can't sign in on the till and new devices can't be paired. The dashboard and reports still work.",
        `Pay to continue. If it is still unpaid on ${d.lastBeforeEnd}, the subscription ends.`,
      ],
      ended: (d) => [
        `The subscription has ended. The shop's data will be deleted after ${d.deleteAfter}.`,
        'Pay before then to turn it back on, or ask for a copy of the data on the Subscription page.',
      ],
    },
  },
}

const dayBefore = (day: string) => addDays(day, -1)

export const renderBillingReminder = (i: BillingReminderInput): RenderedEmail => {
  const c = COPY[i.locale]
  const long = (day: string) => formatLongDay(day, i.locale)
  // Trial and coverage reminders count to the coverage end; past-due ones to the pause.
  const days =
    i.kind === 'past_due_7' ? daysBetween(i.today, i.pauseFrom) : daysBetween(i.today, i.coverageEnd)
  const dates: Dates = {
    days,
    coverageEnd: long(i.coverageEnd),
    lastBeforePause: long(dayBefore(i.pauseFrom)),
    pauseFrom: long(i.pauseFrom),
    lastBeforeEnd: long(dayBefore(i.endsFrom)),
    deleteAfter: long(i.deleteAfter),
    price: formatIdr(i.monthlyPrice),
  }
  const lines = c.body[i.kind](dates)
  const reference = c.reference(i.referenceCode)
  const subject = c.subject[i.kind](i.shopName, days)
  const title = c.title[i.kind](days)
  const text = `${title}\n\n${lines.join('\n\n')}\n\n${reference}\n\n${c.cta}: ${i.link}\n\n${c.footer}\n`
  const html = renderLayout({
    locale: i.locale,
    preheader: lines[0] ?? title,
    eyebrow: c.eyebrow,
    title,
    subtitle: i.shopName,
    logoUrl: logoUrlFor(i.link),
    blocks: [...lines.map(paragraph), infoLine(reference), button(c.cta, i.link)],
    footer: ['ZuruPOS', c.footer],
  })
  return { subject, text, html }
}

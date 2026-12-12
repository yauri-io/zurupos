// Toko and Detail toko (SPEC §19.8).
import type { Kysely } from 'kysely'
import type { DB } from '../../../db/types.js'
import { addDays, type SubscriptionStatus } from '../../../domain/subscription-status.js'
import { apiError } from '../../../http/errors.js'
import { iso, isoOrNull, money } from '../../../http/serialize.js'
import * as q from './queries.js'
import { supportCard } from '../support/service.js'
import { goneQuiet, stateOf } from './state.js'

const waLink = (phone: string | null) => {
  if (!phone) return null
  const digits = phone.replace(/[^0-9]/g, '').replace(/^0/, '62')
  return digits.length >= 8 ? `https://wa.me/${digits}` : null
}

export const presentShop = (r: q.ShopRow) => {
  const s = stateOf(r)
  return {
    id: r.id,
    name: r.name,
    status: s.status,
    today: r.today,
    coverage_end: s.coverage_end,
    pause_from: s.pause_from,
    ends_from: s.ends_from,
    delete_after: s.delete_after,
    trial_ends_at: r.trial_ends_at,
    paid_until: r.paid_until,
    paused_manually_at: isoOrNull(r.paused_manually_at),
    pause_reason_public: r.pause_reason_public,
    ended_at: isoOrNull(r.ended_at),
    free: r.free_since !== null,
    free_until: r.free_since === null ? null : r.free_until,
    reference_code: r.reference_code,
    yearly_offered: r.yearly_offered,
    promoter_id: r.promoter_id,
    promoter_name: r.promoter_name,
    owner_name: r.owner_name,
    owner_email: r.owner_email,
    phone: r.phone,
    whatsapp: waLink(r.phone),
    created_at: iso(r.created_at),
    last_order_at: isoOrNull(r.last_order_at),
    last_device_seen_at: isoOrNull(r.last_device_seen_at),
    orders_7d: r.orders_7d,
    // Kolom *Bantuan* (SPEC §20.5): when the shop's support access ends, if on.
    support_until: isoOrNull(r.support_until),
    gone_quiet: goneQuiet(r, s),
    due_for_deletion: s.status === 'ended' && s.delete_after !== null && r.today > s.delete_after,
  }
}

export const listShops = async (db: Kysely<DB>, f: { status?: SubscriptionStatus; q?: string }) => {
  const needle = f.q?.trim().toLowerCase()
  return (await q.shopRows(db))
    .map(presentShop)
    .filter((s) => !f.status || s.status === f.status)
    .filter(
      (s) =>
        !needle ||
        [s.name, s.owner_name, s.owner_email, s.reference_code, s.phone].some((v) =>
          v?.toLowerCase().includes(needle),
        ),
    )
}

export const shopDetail = async (db: Kysely<DB>, tenantId: string) => {
  const [row] = await q.shopRows(db, { id: tenantId })
  if (!row) throw apiError('NOT_FOUND')
  const from = addDays(row.today, -29)
  const [days, events, claims, menuPublished, support] = await Promise.all([
    q.dailyOrders(db, tenantId, from),
    q.events(db, tenantId),
    q.claimsOf(db, tenantId),
    q.menuPublished(db, tenantId),
    supportCard(db, tenantId),
  ])
  const byDay = new Map(days.map((d) => [d.business_date, d]))
  return {
    shop: presentShop(row),
    menu_published: menuPublished,
    support,
    daily: Array.from({ length: 30 }, (_, i) => {
      const date = addDays(from, i)
      const d = byDay.get(date)
      return {
        date,
        orders_paid: d?.orders_paid ?? 0,
        orders_voided: d?.orders_voided ?? 0,
        staff_logins: d?.staff_logins ?? 0,
      }
    }),
    events: events.map((e) => ({
      id: e.id,
      kind: e.kind,
      days: e.days,
      months: e.months,
      amount: e.amount === null ? null : money(e.amount),
      paid_on: e.paid_on,
      bank_reference: e.bank_reference,
      receipt_number: e.receipt_number,
      reason_public: e.reason_public,
      note_internal: e.note_internal,
      before: e.before,
      after: e.after,
      by_operator: e.actor_operator_id !== null,
      created_at: iso(e.created_at),
    })),
    claims: claims.map((c) => ({
      id: c.id,
      months: c.months,
      amount: money(c.amount),
      transferred_on: c.transferred_on,
      sender_name: c.sender_name,
      sender_bank: c.sender_bank,
      has_proof: c.proof_media_key !== null,
      status: c.status,
      reject_reason_public: c.reject_reason_public,
      created_at: iso(c.created_at),
      decided_at: isoOrNull(c.decided_at),
    })),
  }
}

// The operator's actions on a shop (SPEC §19.8, D-102, D-104). Each is one
// transaction: lock the subscription row, change facts (never a status), write
// one billing_events row with the facts before and after, enqueue the owner's
// email. Dates are the shop's business dates.
import { sql, type Kysely, type Transaction } from 'kysely'
import type { DB } from '../../../db/types.js'
import { addDays } from '../../../domain/subscription-status.js'
import { apiError } from '../../../http/errors.js'
import { enqueueEmail } from '../../../outbox/enqueue.js'
import { renderBillingNotice, type BillingNotice } from '../../../outbox/templates/billing-notice.js'
import type { OperatorConfig } from '../../config.js'
import { shopRows, type ShopRow } from './queries.js'
import { stateOf } from './state.js'

type Trx = Transaction<DB>
type Ctx = { db: Kysely<DB>; config: OperatorConfig; operatorId: string }

type Facts = {
  trial_ends_at: string
  paid_until: string | null
  paused_manually_at: string | null
  pause_reason_public: string | null
  ended_at: string | null
  free_since: string | null
  free_until: string | null
}
const factsOf = (r: ShopRow): Facts => ({
  trial_ends_at: r.trial_ends_at,
  paid_until: r.paid_until,
  paused_manually_at: r.paused_manually_at?.toISOString() ?? null,
  pause_reason_public: r.pause_reason_public,
  ended_at: r.ended_at?.toISOString() ?? null,
  free_since: r.free_since?.toISOString() ?? null,
  free_until: r.free_until,
})

type Patch = Partial<{
  trial_ends_at: string
  paid_until: string | null
  paused_manually_at: Date | null
  pause_reason_public: string | null
  ended_at: Date | null
  free_since: Date | null
  free_until: string | null
}>
type Event = {
  kind:
    | 'days_added'
    | 'payment_recorded'
    | 'paused'
    | 'resumed'
    | 'dates_corrected'
    | 'ended'
    | 'reactivated'
    | 'free_started'
    | 'free_ended'
  days?: number
  months?: number
  amount?: bigint
  paid_on?: string
  bank_reference?: string | null
  claim_id?: string | null
  receipt_number?: string
  reason_public?: string | null
  note_internal?: string | null
}
type Plan = {
  patch: Patch
  event: Event
  notice?: (after: ShopRow) => BillingNotice
  // Extra writes in the same transaction (e.g. accepting a claim).
  also?: (trx: Trx) => Promise<void>
}

const textOrNull = (v: string | null | undefined) => (v?.trim() ? v.trim() : null)

export const lockShop = async (trx: Trx, tenantId: string) => {
  const [row] = await shopRows(trx, { id: tenantId, lock: true })
  if (!row) throw apiError('NOT_FOUND')
  return row
}

// Runs plan(before) as one transaction and returns the shop after.
const act = async (ctx: Ctx, tenantId: string, plan: (before: ShopRow, trx: Trx) => Promise<Plan> | Plan) =>
  ctx.db.transaction().execute(async (trx) => {
    const before = await lockShop(trx, tenantId)
    const p = await plan(before, trx)
    if (Object.keys(p.patch).length > 0) {
      await trx.updateTable('subscriptions').set(p.patch).where('tenant_id', '=', tenantId).execute()
    }
    if (p.also) await p.also(trx)
    const [after] = await shopRows(trx, { id: tenantId })
    if (!after) throw new Error('shop vanished')
    const e = p.event
    await trx
      .insertInto('billing_events')
      .values({
        tenant_id: tenantId,
        kind: e.kind,
        days: e.days ?? null,
        months: e.months ?? null,
        amount: e.amount ?? null,
        paid_on: e.paid_on ?? null,
        bank_reference: textOrNull(e.bank_reference),
        claim_id: e.claim_id ?? null,
        receipt_number: e.receipt_number ?? null,
        reason_public: textOrNull(e.reason_public),
        note_internal: textOrNull(e.note_internal),
        before: factsOf(before),
        after: factsOf(after),
        actor_operator_id: ctx.operatorId,
      })
      .execute()
    if (p.notice && after.owner_email) {
      await enqueueEmail(trx, {
        tenantId,
        kind: 'billing_notice',
        to: [after.owner_email],
        email: renderBillingNotice({
          locale: after.owner_locale === 'en' ? 'en' : 'id',
          shopName: after.name,
          link: `${ctx.config.dashboardUrl}/billing`,
          notice: p.notice(after),
        }),
      })
    }
    return after
  })

const needReason = (reason: string | undefined | null) => {
  if (!textOrNull(reason)) throw apiError('VALIDATION', { field: 'reason_public', problem: 'required' })
  return (reason ?? '').trim()
}

// *Tambah hari gratis* / *Perpanjang masa uji*: onto the trial while nothing is
// paid beyond it, otherwise onto the paid period.
export const addFreeDays = (
  ctx: Ctx,
  tenantId: string,
  input: { days: number; reason_public: string; note_internal?: string },
) =>
  act(ctx, tenantId, (b) => {
    const reason = needReason(input.reason_public)
    const onTrial = b.paid_until === null || b.paid_until <= b.trial_ends_at
    return {
      patch: onTrial
        ? { trial_ends_at: addDays(b.trial_ends_at, input.days) }
        : { paid_until: addDays(b.paid_until ?? b.trial_ends_at, input.days) },
      event: {
        kind: 'days_added',
        days: input.days,
        reason_public: reason,
        note_internal: input.note_internal ?? null,
      },
    }
  })

// Kuitansi numbers ZR-YYYY-NNNNN, counted per year (Asia/Jakarta).
const nextReceipt = async (trx: Trx): Promise<{ number: string; issuedOn: string }> => {
  const { rows } = await sql<{ year: number; n: number; issued_on: string }>`
    with y as (select (now() at time zone 'Asia/Jakarta')::date as d)
    insert into receipt_counters (year, last_number)
    select extract(year from y.d)::int, 1 from y
    on conflict (year) do update set last_number = receipt_counters.last_number + 1
    returning year, last_number as n, (select d::text from y) as issued_on`.execute(trx)
  const r = rows[0]
  if (!r) throw new Error('receipt counter')
  return { number: `ZR-${r.year}-${String(r.n).padStart(5, '0')}`, issuedOn: r.issued_on }
}

// *Catat pembayaran* (§19.8): from where coverage ended, so the billing date stays
// put; from today when the shop had ended (reactivated). Month arithmetic is
// Postgres `date + interval` (day 29–31 clamps to the month's end).
export const recordPayment = (
  ctx: Ctx,
  tenantId: string,
  input: {
    months: 1 | 12
    amount: number
    paid_on: string
    bank_reference?: string | null
    claim_id?: string | null
    note_internal?: string | null
  },
) =>
  act(ctx, tenantId, async (b, trx) => {
    const s = stateOf(b)
    if (s.coverage_end === null && s.status !== 'ended') throw apiError('CONFLICT', { reason: 'free' })
    if (input.paid_on > b.today) throw apiError('VALIDATION', { field: 'paid_on', problem: 'future' })
    let claimId: string | null = null
    if (input.claim_id) {
      const claim = await trx
        .selectFrom('payment_claims')
        .select(['id', 'status'])
        .where('id', '=', input.claim_id)
        .where('tenant_id', '=', tenantId)
        .forUpdate()
        .executeTakeFirst()
      if (!claim) throw apiError('NOT_FOUND')
      if (claim.status !== 'pending') throw apiError('CONFLICT', { reason: 'claim_decided' })
      claimId = claim.id
    }
    const ended = s.status === 'ended'
    const start = ended ? b.today : addDays(s.coverage_end ?? b.today, 1)
    const { rows } = await sql<{ until: string }>`
      select ((${start}::date + make_interval(months => ${input.months}))::date - 1)::text as until`.execute(
      trx,
    )
    const paidUntil = rows[0]?.until ?? start
    const receipt = await nextReceipt(trx)
    const amount = BigInt(input.amount)
    return {
      patch: ended ? { paid_until: paidUntil, ended_at: null } : { paid_until: paidUntil },
      event: {
        kind: ended ? 'reactivated' : 'payment_recorded',
        months: input.months,
        amount,
        paid_on: input.paid_on,
        bank_reference: input.bank_reference ?? null,
        claim_id: claimId,
        receipt_number: receipt.number,
        note_internal: input.note_internal ?? null,
      },
      also: async (t) => {
        if (claimId === null) return
        await t
          .updateTable('payment_claims')
          .set({ status: 'accepted', decided_at: new Date(), decided_by_operator_id: ctx.operatorId })
          .where('id', '=', claimId)
          .execute()
      },
      notice: (after) => ({
        kind: 'payment_recorded',
        receiptNumber: receipt.number,
        amount,
        months: input.months,
        paidOn: input.paid_on,
        paidUntil: after.paid_until ?? paidUntil,
        issuedOn: receipt.issuedOn,
        issuer: { name: ctx.config.billing.entityName, address: ctx.config.billing.entityAddress },
        referenceCode: after.reference_code,
      }),
    }
  })

// *Jeda* / *Lanjutkan*: a manual pause takes effect at once; the clock keeps
// running (§19.3). Ending staff sessions isn't offered: zuru_operator has no
// grant on sessions (§19.5, D-104).
export const pause = (ctx: Ctx, tenantId: string, input: { reason_public: string; note_internal?: string }) =>
  act(ctx, tenantId, (b) => {
    if (b.paused_manually_at !== null) throw apiError('CONFLICT', { reason: 'already_paused' })
    const reason = needReason(input.reason_public)
    return {
      patch: { paused_manually_at: new Date(), pause_reason_public: reason },
      event: { kind: 'paused', reason_public: reason, note_internal: input.note_internal ?? null },
      notice: () => ({ kind: 'paused', reason }),
    }
  })

export const resume = (
  ctx: Ctx,
  tenantId: string,
  input: { reason_public?: string; note_internal?: string },
) =>
  act(ctx, tenantId, (b) => {
    if (b.paused_manually_at === null) throw apiError('CONFLICT', { reason: 'not_paused' })
    return {
      patch: { paused_manually_at: null, pause_reason_public: null },
      event: {
        kind: 'resumed',
        reason_public: input.reason_public ?? null,
        note_internal: input.note_internal ?? null,
      },
    }
  })

// *Perbaiki tanggal*: the escape hatch (§19.8). Reason required.
export const correctDates = (
  ctx: Ctx,
  tenantId: string,
  input: { trial_ends_at: string; paid_until: string | null; reason_public: string; note_internal?: string },
) =>
  act(ctx, tenantId, () => ({
    patch: { trial_ends_at: input.trial_ends_at, paid_until: input.paid_until },
    event: {
      kind: 'dates_corrected',
      reason_public: needReason(input.reason_public),
      note_internal: input.note_internal ?? null,
    },
  }))

// *Akhiri langganan*: confirmed by typing the shop's name.
export const end = (
  ctx: Ctx,
  tenantId: string,
  input: { confirm_name: string; reason_public?: string; note_internal?: string },
) =>
  act(ctx, tenantId, (b) => {
    if (input.confirm_name.trim() !== b.name.trim()) {
      throw apiError('VALIDATION', { field: 'confirm_name', problem: 'mismatch' })
    }
    if (b.ended_at !== null) throw apiError('CONFLICT', { reason: 'already_ended' })
    return {
      patch: { ended_at: new Date() },
      event: {
        kind: 'ended',
        reason_public: input.reason_public ?? null,
        note_internal: input.note_internal ?? null,
      },
      notice: (after) => ({
        kind: 'ended',
        deleteAfter: stateOf(after).delete_after ?? addDays(after.today, 30),
        reason: textOrNull(input.reason_public),
      }),
    }
  })

// *Gratiskan* (D-102): open-ended (free_until null) or until a date. Doing it
// again changes the end date.
export const makeFree = (
  ctx: Ctx,
  tenantId: string,
  input: { free_until: string | null; reason_public: string; note_internal?: string },
) =>
  act(ctx, tenantId, (b) => {
    const reason = needReason(input.reason_public)
    if (input.free_until !== null && input.free_until < b.today) {
      throw apiError('VALIDATION', { field: 'free_until', problem: 'past' })
    }
    return {
      patch: { free_since: b.free_since ?? new Date(), free_until: input.free_until },
      event: { kind: 'free_started', reason_public: reason, note_internal: input.note_internal ?? null },
      notice: () => ({ kind: 'free_started', freeUntil: input.free_until, reason }),
    }
  })

// *Akhiri gratis* (D-102): free until today, so the usual clock starts from here
// (clearing free_since would date coverage back to the trial).
export const endFree = (
  ctx: Ctx,
  tenantId: string,
  input: { reason_public?: string; note_internal?: string },
) =>
  act(ctx, tenantId, (b) => {
    if (b.free_since === null) throw apiError('CONFLICT', { reason: 'not_free' })
    return {
      patch: { free_until: b.today },
      event: {
        kind: 'free_ended',
        reason_public: input.reason_public ?? null,
        note_internal: input.note_internal ?? null,
      },
    }
  })

// Not billing facts, so no billing event: operator_log (D-104).
export const setYearlyOffer = (ctx: Ctx, tenantId: string, offered: boolean) =>
  ctx.db.transaction().execute(async (trx) => {
    const b = await lockShop(trx, tenantId)
    await trx
      .updateTable('subscriptions')
      .set({ yearly_offered: offered })
      .where('tenant_id', '=', tenantId)
      .execute()
    await trx
      .insertInto('operator_log')
      .values({
        operator_id: ctx.operatorId,
        action: offered ? 'yearly_offered' : 'yearly_withdrawn',
        tenant_id: tenantId,
        tenant_name: b.name,
      })
      .execute()
  })

// *Turunkan menu online* (D-103, D-104): switch the published menu off. The
// grant and policy allow nothing else on menu_profiles.
export const unpublishMenu = (ctx: Ctx, tenantId: string) =>
  ctx.db.transaction().execute(async (trx) => {
    const b = await lockShop(trx, tenantId)
    await trx
      .updateTable('menu_profiles')
      .set({ is_published: false })
      .where('tenant_id', '=', tenantId)
      .execute()
    await trx
      .insertInto('operator_log')
      .values({
        operator_id: ctx.operatorId,
        action: 'menu_unpublished',
        tenant_id: tenantId,
        tenant_name: b.name,
      })
      .execute()
  })

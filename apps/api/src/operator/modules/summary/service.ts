// Ringkasan (SPEC §19.8), also the weekly digest's numbers.
import { sql, type Kysely } from 'kysely'
import type { DB } from '../../../db/types.js'
import { SUBSCRIPTION_STATUSES, type SubscriptionStatus } from '../../../domain/subscription-status.js'
import { money } from '../../../http/serialize.js'
import { daysBetween } from '../../../domain/subscription-status.js'
import { shopRows } from '../shops/queries.js'
import { presentShop } from '../shops/service.js'

export const summary = async (db: Kysely<DB>) => {
  const shops = (await shopRows(db)).map(presentShop)
  const counts = Object.fromEntries(SUBSCRIPTION_STATUSES.map((s) => [s, 0])) as Record<
    SubscriptionStatus,
    number
  >
  for (const s of shops) counts[s.status]++
  // This calendar month in Asia/Jakarta (the operator's month).
  const { rows } = await sql<{ shops: number; rupiah: bigint | null }>`
    select count(distinct tenant_id)::int as shops, sum(amount) as rupiah
    from billing_events
    where kind in ('payment_recorded', 'reactivated')
      and date_trunc('month', created_at at time zone 'Asia/Jakarta')
        = date_trunc('month', now() at time zone 'Asia/Jakarta')`.execute(db)
  const claims = await db
    .selectFrom('payment_claims')
    .select((eb) => eb.fn.countAll<string>().as('n'))
    .where('status', '=', 'pending')
    .executeTakeFirstOrThrow()
  const brief = (s: (typeof shops)[number]) => ({
    id: s.id,
    name: s.name,
    status: s.status,
    coverage_end: s.coverage_end,
  })
  return {
    counts,
    paid_this_month: { shops: rows[0]?.shops ?? 0, rupiah: money(rows[0]?.rupiah ?? 0n) },
    claims_waiting: Number(claims.n),
    trials_ending: shops
      .filter(
        (s) => s.status === 'trial' && s.coverage_end !== null && daysBetween(s.today, s.coverage_end) <= 7,
      )
      .map(brief),
    past_due: shops
      .filter((s) => s.status === 'past_due')
      .map((s) => ({ ...brief(s), pause_from: s.pause_from })),
    pausing_tomorrow: shops
      .filter(
        (s) => s.status === 'past_due' && s.pause_from !== null && daysBetween(s.today, s.pause_from) === 1,
      )
      .map(brief),
    due_for_deletion: shops
      .filter((s) => s.due_for_deletion)
      .map((s) => ({ ...brief(s), delete_after: s.delete_after })),
    gone_quiet: shops
      .filter((s) => s.gone_quiet)
      .map((s) => ({
        ...brief(s),
        last_order_at: s.last_order_at,
        last_device_seen_at: s.last_device_seen_at,
      })),
  }
}

export type Summary = Awaited<ReturnType<typeof summary>>

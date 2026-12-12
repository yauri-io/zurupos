// Reads across shops as zuru_operator: billing facts, owner contacts and daily
// usage counts only (SPEC §19.1 #4, §19.5). Each shop's "today" is its own
// business date (§12.1, D-101).
import { sql, type Kysely, type Transaction } from 'kysely'
import type { DB } from '../../../db/types.js'

type Db = Kysely<DB> | Transaction<DB>

export type ShopRow = {
  id: string
  name: string
  phone: string | null
  timezone: string
  created_at: Date
  today: string
  trial_ends_at: string
  paid_until: string | null
  paused_manually_at: Date | null
  pause_reason_public: string | null
  ended_at: Date | null
  ended_on: string | null
  free_since: Date | null
  free_until: string | null
  reference_code: string
  yearly_offered: boolean
  promoter_id: string | null
  // From the invite the shop signed up with, until promoters exist (B4, D-109).
  promoter_name: string | null
  owner_name: string | null
  owner_email: string | null
  owner_locale: string | null
  last_order_at: Date | null
  last_device_seen_at: Date | null
  orders_7d: number
  orders_last2: number
  orders_before: number
  support_until: Date | null
}

// `lock` takes the subscription row FOR UPDATE (actions, §19.8).
export const shopRows = async (db: Db, opts: { id?: string; lock?: boolean } = {}): Promise<ShopRow[]> => {
  const { rows } = await sql<ShopRow>`
    with base as (
      select t.id, t.name, t.phone, t.timezone, t.created_at,
             ((now() at time zone t.timezone) - make_interval(hours => t.business_day_cutoff_hour))::date as today,
             t.business_day_cutoff_hour as cutoff
      from tenants t
      ${opts.id === undefined ? sql`` : sql`where t.id = ${opts.id}`}
    )
    select b.id, b.name, b.phone, b.timezone, b.created_at, b.today::text as today,
           s.trial_ends_at::text as trial_ends_at, s.paid_until::text as paid_until,
           s.paused_manually_at, s.pause_reason_public, s.ended_at,
           ((s.ended_at at time zone b.timezone) - make_interval(hours => b.cutoff))::date::text as ended_on,
           s.free_since, s.free_until::text as free_until, s.reference_code, s.yearly_offered, s.promoter_id,
           o.name as owner_name, o.email::text as owner_email, o.locale as owner_locale,
           st.last_order_at, st.last_device_seen_at,
           coalesce(st.orders_7d, 0)::int as orders_7d,
           coalesce(st.orders_last2, 0)::int as orders_last2,
           coalesce(st.orders_before, 0)::int as orders_before,
           (select max(g.expires_at) from support_grants g
            where g.tenant_id = b.id and g.revoked_at is null and g.expires_at > now()) as support_until,
           (select i.promoter_name from signup_invites i
            where i.used_by_tenant_id = b.id order by i.used_at limit 1) as promoter_name
    from base b
    join subscriptions s on s.tenant_id = b.id
    left join lateral (
      select u.name, u.email, u.locale from users u
      where u.tenant_id = b.id and u.role = 'owner' and u.is_active
      order by u.id limit 1
    ) o on true
    left join lateral (
      select max(d.last_order_at) as last_order_at, max(d.last_device_seen_at) as last_device_seen_at,
             sum(d.orders_paid) filter (where d.business_date > b.today - 7) as orders_7d,
             sum(d.orders_paid) filter (where d.business_date between b.today - 2 and b.today - 1) as orders_last2,
             sum(d.orders_paid) filter (where d.business_date < b.today - 2) as orders_before
      from tenant_daily_stats d where d.tenant_id = b.id
    ) st on true
    order by b.name, b.id
    ${opts.lock ? sql`for update of s` : sql``}`.execute(db)
  return rows
}

// Paid orders per business date, the last 30 days (Detail toko chart).
export const dailyOrders = (db: Db, tenantId: string, from: string) =>
  db
    .selectFrom('tenant_daily_stats')
    .select(['business_date', 'orders_paid', 'orders_voided', 'staff_logins'])
    .where('tenant_id', '=', tenantId)
    .where('business_date', '>=', from)
    .orderBy('business_date')
    .execute()

// Every column, note_internal included: this is the operator's own timeline.
export const events = (db: Db, tenantId: string) =>
  db
    .selectFrom('billing_events')
    .selectAll()
    .where('tenant_id', '=', tenantId)
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .execute()

export const claimsOf = (db: Db, tenantId: string) =>
  db
    .selectFrom('payment_claims')
    .selectAll()
    .where('tenant_id', '=', tenantId)
    .orderBy('created_at', 'desc')
    .execute()

export const menuPublished = async (db: Db, tenantId: string) =>
  (
    await db
      .selectFrom('menu_profiles')
      .select('is_published')
      .where('tenant_id', '=', tenantId)
      .executeTakeFirst()
  )?.is_published ?? false

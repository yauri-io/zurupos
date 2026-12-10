// Daily usage counts (SPEC §19.4): written by the shop's own transactions, so
// the operator console (B3) can see how much a shop uses ZuruPOS without any
// cross-tenant job. Counts and times only: no amounts, items or names.
//
// Each upsert locks the shop's row for the day, so callers run it as the last
// write of their transaction: every transaction that takes this lock takes no
// other lock after it, which keeps it out of any lock cycle (orders, voids and
// staff logins of one shop all touch the same row).
import { sql } from 'kysely'
import type { Tx } from '../db/with-tenant.js'
import { shopToday } from './business-date.js'

// The device heartbeat (every 30 s) refreshes last_device_seen_at at most this often.
export const DEVICE_SEEN_INTERVAL_MS = 5 * 60_000

// A paid order, on the order's business date and at its paid_at time (§7.2).
export const countPaidOrder = (trx: Tx, tenantId: string, businessDate: string, paidAt: Date) =>
  sql`
    insert into tenant_daily_stats (tenant_id, business_date, orders_paid, first_order_at, last_order_at)
    values (${tenantId}, ${businessDate}::date, 1, ${paidAt}, ${paidAt})
    on conflict (tenant_id, business_date) do update
    set orders_paid = tenant_daily_stats.orders_paid + 1,
        first_order_at = least(tenant_daily_stats.first_order_at, excluded.first_order_at),
        last_order_at = greatest(tenant_daily_stats.last_order_at, excluded.last_order_at)`.execute(trx)

// The counters below use the shop's business date at the time of the event.
type DayCounter = 'orders_voided' | 'staff_logins'

const countToday = (trx: Tx, tenantId: string, counter: DayCounter) =>
  sql`
    insert into tenant_daily_stats (tenant_id, business_date, ${sql.ref(counter)})
    select t.id, ${shopToday('t')}, 1 from tenants t where t.id = ${tenantId}
    on conflict (tenant_id, business_date) do update
    set ${sql.ref(counter)} = tenant_daily_stats.${sql.ref(counter)} + 1`.execute(trx)

// A void, counted on the day it happened (D-101), not the order's day.
export const countVoid = (trx: Tx, tenantId: string) => countToday(trx, tenantId, 'orders_voided')

// A staff PIN login on a device (POST /v1/device/sessions).
export const countStaffLogin = (trx: Tx, tenantId: string) => countToday(trx, tenantId, 'staff_logins')

export const markDeviceSeen = (trx: Tx, tenantId: string, seenAt: Date) =>
  sql`
    insert into tenant_daily_stats (tenant_id, business_date, last_device_seen_at)
    select t.id, ${shopToday('t')}, ${seenAt} from tenants t where t.id = ${tenantId}
    on conflict (tenant_id, business_date) do update
    set last_device_seen_at = greatest(tenant_daily_stats.last_device_seen_at, excluded.last_device_seen_at)`.execute(
    trx,
  )

// Whether a heartbeat should refresh last_device_seen_at, given when this device
// was last seen before it.
export const deviceSeenIsDue = (previous: Date | null, now: Date) =>
  previous === null || now.getTime() - previous.getTime() >= DEVICE_SEEN_INTERVAL_MS

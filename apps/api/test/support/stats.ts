import type pg from 'pg'
import { inTx } from './pg.js'

export type DayStats = {
  business_date: string
  orders_paid: number
  orders_voided: number
  staff_logins: number
  first_order_at: Date | null
  last_order_at: Date | null
  last_device_seen_at: Date | null
}

// The shop's tenant_daily_stats row for its business date today (zeros if none yet).
export const statsToday = (pool: pg.Pool, tenantId: string): Promise<DayStats> =>
  inTx(pool, tenantId, async (c) => {
    const { rows } = await c.query<DayStats>(
      `with today as (
         select ((now() at time zone timezone) - make_interval(hours => business_day_cutoff_hour))::date as d
         from tenants where id = $1
       )
       select today.d::text as business_date,
              coalesce(s.orders_paid, 0) as orders_paid,
              coalesce(s.orders_voided, 0) as orders_voided,
              coalesce(s.staff_logins, 0) as staff_logins,
              s.first_order_at, s.last_order_at, s.last_device_seen_at
       from today
       left join tenant_daily_stats s on s.tenant_id = $1 and s.business_date = today.d`,
      [tenantId],
    )
    const row = rows[0]
    if (!row) throw new Error('statsToday: no tenant')
    return row
  })

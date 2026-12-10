// Billing facts for tests. zuru_app can't change a subscription (SPEC §19.4), so
// tests do it the way the operator will, as the table owner inside the shop's
// tenant context (FORCE RLS applies to the owner too).
import pg from 'pg'
import { inTx } from './pg.js'

export type Facts = Partial<{
  trial_ends_at: string
  paid_until: string | null
  paused_manually_at: Date | null
  ended_at: Date | null
  free_since: Date | null
  free_until: string | null
  yearly_offered: boolean
}>

export const ownerPool = (max = 2): pg.Pool => {
  const url = process.env['TEST_MIGRATION_DATABASE_URL']
  if (!url) throw new Error('TEST_MIGRATION_DATABASE_URL is not set')
  return new pg.Pool({ connectionString: url.replace('?sslmode=disable', ''), max })
}

export const setFacts = async (pool: pg.Pool, tenantId: string, facts: Facts): Promise<void> => {
  const cols = Object.keys(facts)
  if (cols.length === 0) return
  await inTx(pool, tenantId, async (c) => {
    const res = await c.query(
      `update subscriptions set ${cols.map((col, i) => `${col} = $${i + 2}`).join(', ')} where tenant_id = $1`,
      [tenantId, ...cols.map((col) => facts[col as keyof Facts])],
    )
    if (res.rowCount !== 1) throw new Error('setFacts: no subscription row')
  })
}

// The shop's business date today, plus n days (SPEC §12.1).
export const shopDay = async (pool: pg.Pool, tenantId: string, n = 0): Promise<string> =>
  inTx(pool, tenantId, async (c) => {
    const { rows } = await c.query<{ d: string }>(
      `select (((now() at time zone timezone) - make_interval(hours => business_day_cutoff_hour))::date + $2::int)::text as d
       from tenants where id = $1`,
      [tenantId, n],
    )
    const d = rows[0]?.d
    if (!d) throw new Error('shopDay: no tenant')
    return d
  })

// Facts for a status reached by date alone, from the shop's business date.
export const factsFor = async (
  pool: pg.Pool,
  tenantId: string,
  status: 'trial' | 'past_due' | 'paused' | 'ended',
): Promise<Facts> => {
  const back = { trial: 10, past_due: -1, paused: -15, ended: -61 }[status]
  return {
    trial_ends_at: await shopDay(pool, tenantId, back),
    paid_until: null,
    paused_manually_at: null,
    ended_at: null,
    free_since: null,
    free_until: null,
  }
}

// SPEC §19.6 (B1): signup creates the subscription and its trial_started event.
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { REFERENCE_CODE } from '../../src/billing/reference-code.js'
import { loadSubscription, startTrial } from '../../src/billing/subscription.js'
import { withTenant } from '../../src/db/with-tenant.js'
import { addDays, localClock } from '../../src/domain/report-schedule.js'
import { createTestApp, signupShop, type Shop, type TestApp } from '../support/app.js'
import { appPool, inTx } from '../support/pg.js'

// Lets a test force the next reference codes (to provoke a collision).
const forced = vi.hoisted(() => ({ codes: [] as string[] }))
vi.mock('../../src/billing/reference-code.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/billing/reference-code.js')>()
  return { ...real, newReferenceCode: () => forced.codes.shift() ?? real.newReferenceCode() }
})

let t: TestApp
let shop: Shop
const pool = appPool(2)

beforeAll(async () => {
  t = await createTestApp()
  shop = await signupShop(t.app, 'billing')
})
afterAll(async () => {
  await t.close()
  await pool.end()
})

const subscriptionRow = (tenantId: string) =>
  inTx(pool, tenantId, async (c) => {
    const { rows } = await c.query<{
      trial_ends_at: string
      paid_until: string | null
      paused_manually_at: Date | null
      ended_at: Date | null
      reference_code: string
      yearly_offered: boolean
      expected: string
    }>(
      `select s.trial_ends_at::text, s.paid_until, s.paused_manually_at, s.ended_at, s.reference_code,
              s.yearly_offered,
              (((now() at time zone t.timezone) - make_interval(hours => t.business_day_cutoff_hour))::date + 14)::text
                as expected
       from subscriptions s join tenants t on t.id = s.tenant_id`,
    )
    return rows
  })

const events = (tenantId: string) =>
  inTx(pool, tenantId, async (c) => {
    const { rows } = await c.query<{
      kind: string
      days: number | null
      before: unknown
      after: Record<string, unknown>
      reason_public: string | null
    }>('select kind, days, before, after, reason_public from billing_events order by created_at, id')
    return rows
  })

describe('signup', () => {
  it('starts a 14-day trial from the shop business date, with a reference code', async () => {
    const rows = await subscriptionRow(shop.tenantId)
    expect(rows).toHaveLength(1)
    const [row] = rows
    expect(row?.trial_ends_at).toBe(row?.expected)
    expect(row).toMatchObject({
      paid_until: null,
      paused_manually_at: null,
      ended_at: null,
      yearly_offered: false,
    })
    expect(row?.reference_code).toMatch(REFERENCE_CODE)
  })

  it('writes one trial_started event with the facts after', async () => {
    const [row] = await subscriptionRow(shop.tenantId)
    expect(await events(shop.tenantId)).toEqual([
      {
        kind: 'trial_started',
        days: 14,
        before: null,
        reason_public: null,
        after: {
          trial_ends_at: row?.trial_ends_at,
          paid_until: null,
          paused_manually_at: null,
          pause_reason_public: null,
          ended_at: null,
          free_since: null,
          free_until: null,
        },
      },
    ])
  })

  it('the shop is in trial, covered until the trial end', async () => {
    const [row] = await subscriptionRow(shop.tenantId)
    const state = await withTenant(t.db, shop.tenantId, (trx) => loadSubscription(trx, shop.tenantId))
    expect(state).toMatchObject({ status: 'trial', coverage_end: row?.trial_ends_at })
    expect(state.reference_code).toBe(row?.reference_code)
  })

  it('gives every shop its own reference code', async () => {
    const other = await signupShop(t.app, 'billing2')
    const [a] = await subscriptionRow(shop.tenantId)
    const [b] = await subscriptionRow(other.tenantId)
    expect(a?.reference_code).not.toBe(b?.reference_code)
  })
})

describe('startTrial', () => {
  it('retries when the reference code is taken by another shop', async () => {
    const [taken] = await subscriptionRow(shop.tenantId)
    const tenantId = randomUUID()
    const code = taken?.reference_code ?? ''
    forced.codes.push(code, code)
    const result = await withTenant(t.db, tenantId, async (trx) => {
      await trx.insertInto('tenants').values({ id: tenantId, name: 'collision probe' }).execute()
      return startTrial(trx, tenantId)
    })
    // Both forced codes were tried and skipped; the third, random one was kept.
    expect(forced.codes).toEqual([])
    expect(result.reference_code).toMatch(REFERENCE_CODE)
    expect(result.reference_code).not.toBe(code)
    expect(await events(tenantId)).toHaveLength(1)
  })

  it("uses the shop's own timezone and cutoff", async () => {
    const tenantId = randomUUID()
    await withTenant(t.db, tenantId, async (trx) => {
      await trx
        .insertInto('tenants')
        .values({
          id: tenantId,
          name: 'Jayapura probe',
          timezone: 'Asia/Jayapura',
          business_day_cutoff_hour: 6,
        })
        .execute()
      await startTrial(trx, tenantId)
    })
    // Jayapura is UTC+9; with a 06:00 cutoff the business date is the date 6 h ago there.
    const today = localClock(new Date(Date.now() - 6 * 3_600_000), 'Asia/Jayapura').date
    const [row] = await subscriptionRow(tenantId)
    expect(row?.trial_ends_at).toBe(addDays(today, 14))
  })
})

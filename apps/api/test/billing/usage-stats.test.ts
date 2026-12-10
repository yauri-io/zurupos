// SPEC §19.4 (B1): daily usage counts written by the shop's own transactions,
// on the shop's business date. Concurrency and repeated client_order_id are in
// test/orders/concurrency.test.ts and test/orders/create.test.ts.
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { DEVICE_SEEN_INTERVAL_MS, deviceSeenIsDue } from '../../src/billing/usage-stats.js'
import { createTestApp, pinLogin, type TestApp } from '../support/app.js'
import { kopiShop, plainKopi, type KopiShop } from '../support/kopi.js'
import { api } from '../support/menu.js'
import { appPool, inTx } from '../support/pg.js'
import { statsToday } from '../support/stats.js'

let t: TestApp
let s: KopiShop
const pool = appPool(2)

beforeAll(async () => {
  t = await createTestApp()
  s = await kopiShop(t.app, 'stats')
})
afterAll(async () => {
  await t.close()
  await pool.end()
})

const deviceToken = () => (s.as.cashier.kind === 'staff' ? s.as.cashier.deviceToken : '')

const sell = async (expected_total?: number) =>
  api(t.app, s.as.cashier, 'POST', '/v1/orders', {
    client_order_id: randomUUID(),
    order_type: 'takeaway',
    lines: [{ item_id: s.item.kopiSusu, qty: 1, option_ids: plainKopi(s) }],
    payments: [{ method: 'cash', amount: 27500, tendered: 27500 }],
    ...(expected_total === undefined ? {} : { expected_total }),
  })

const heartbeat = () =>
  t.app.inject({
    method: 'POST',
    url: '/v1/device/heartbeat',
    headers: { 'x-device-token': deviceToken() },
    payload: { app_version: '0.1.0+1' },
  })

describe('paid orders', () => {
  it('count on the order business date, with the first and last order time', async () => {
    const before = await statsToday(pool, s.tenantId)
    const first = await sell()
    const second = await sell()
    expect([first.statusCode, second.statusCode]).toEqual([201, 201])
    const paidAt = await inTx(pool, s.tenantId, async (c) => {
      const { rows } = await c.query<{ business_date: string; paid_at: Date }>(
        'select business_date::text, paid_at from orders where id = any($1) order by paid_at',
        [[first.json<{ id: string }>().id, second.json<{ id: string }>().id]],
      )
      return rows
    })
    const after = await statsToday(pool, s.tenantId)
    expect(after.orders_paid).toBe(before.orders_paid + 2)
    expect(paidAt.map((r) => r.business_date)).toEqual([after.business_date, after.business_date])
    expect(after.first_order_at).toEqual(before.first_order_at ?? paidAt[0]?.paid_at)
    expect(after.last_order_at).toEqual(paidAt[1]?.paid_at)
  })

  it('a rejected order is not counted', async () => {
    const before = await statsToday(pool, s.tenantId)
    const res = await sell(1000) // stale expected_total → PRICE_CHANGED
    expect(res.statusCode).toBe(409)
    expect((await statsToday(pool, s.tenantId)).orders_paid).toBe(before.orders_paid)
  })
})

describe('voids', () => {
  it('count on the day of the void and leave the paid count alone', async () => {
    const sold = await sell()
    const before = await statsToday(pool, s.tenantId)
    const res = await api(t.app, s.as.manager, 'POST', `/v1/orders/${sold.json<{ id: string }>().id}/void`, {
      reason: 'Salah input',
      restock: true,
    })
    expect(res.statusCode, res.body).toBe(200)
    const after = await statsToday(pool, s.tenantId)
    expect(after.orders_voided).toBe(before.orders_voided + 1)
    expect(after.orders_paid).toBe(before.orders_paid)
  })

  it('a refused approval PIN is not counted', async () => {
    const sold = await sell()
    const before = await statsToday(pool, s.tenantId)
    const res = await api(t.app, s.as.cashier, 'POST', `/v1/orders/${sold.json<{ id: string }>().id}/void`, {
      reason: 'x',
      restock: false,
      approval: { user_id: s.users.manager.id, pin: '0000' },
    })
    expect(res.statusCode).not.toBe(200)
    expect((await statsToday(pool, s.tenantId)).orders_voided).toBe(before.orders_voided)
  })
})

describe('staff logins', () => {
  it('a PIN login counts; a wrong PIN does not', async () => {
    const before = await statsToday(pool, s.tenantId)
    expect((await pinLogin(t.app, deviceToken(), s.users.cashier.id, s.users.cashier.pin)).statusCode).toBe(
      201,
    )
    expect((await pinLogin(t.app, deviceToken(), s.users.cashier.id, '0000')).statusCode).not.toBe(201)
    expect((await statsToday(pool, s.tenantId)).staff_logins).toBe(before.staff_logins + 1)
  })
})

describe('device heartbeat', () => {
  const lastSeen = () =>
    inTx(pool, s.tenantId, async (c) => {
      const { rows } = await c.query<{ last_seen_at: Date | null }>(
        'select last_seen_at from devices where tenant_id = $1 order by created_at limit 1',
        [s.tenantId],
      )
      return rows[0]?.last_seen_at ?? null
    })

  it('sets last_device_seen_at, then at most every 5 minutes per device', async () => {
    expect((await heartbeat()).statusCode).toBe(200)
    const first = (await statsToday(pool, s.tenantId)).last_device_seen_at
    expect(first).toEqual(await lastSeen())

    // A heartbeat 30 s later doesn't write the stats row again.
    expect((await heartbeat()).statusCode).toBe(200)
    expect((await statsToday(pool, s.tenantId)).last_device_seen_at).toEqual(first)

    // Once the device was last seen 5 minutes ago, the next heartbeat refreshes it.
    await inTx(pool, s.tenantId, (c) =>
      c.query(
        `update devices set last_seen_at = now() - interval '5 minutes 1 second' where tenant_id = $1`,
        [s.tenantId],
      ),
    )
    expect((await heartbeat()).statusCode).toBe(200)
    const refreshed = (await statsToday(pool, s.tenantId)).last_device_seen_at
    expect(refreshed?.getTime()).toBeGreaterThan(first?.getTime() ?? Infinity)
    expect(refreshed).toEqual(await lastSeen())
  })

  it('deviceSeenIsDue', () => {
    const now = new Date('2026-12-10T08:00:00Z')
    expect(deviceSeenIsDue(null, now)).toBe(true)
    expect(deviceSeenIsDue(new Date(now.getTime() - DEVICE_SEEN_INTERVAL_MS + 1), now)).toBe(false)
    expect(deviceSeenIsDue(new Date(now.getTime() - DEVICE_SEEN_INTERVAL_MS), now)).toBe(true)
  })
})

describe('isolation', () => {
  it("one shop's activity never touches another shop's row", async () => {
    const other = await kopiShop(t.app, 'stats-other')
    const before = await statsToday(pool, other.tenantId)
    await sell()
    expect(await statsToday(pool, other.tenantId)).toEqual(before)
  })
})

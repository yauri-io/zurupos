// SPEC §19.3 (B2): what each status does at the door. A sale in progress is
// never refused; new staff PIN logins and device pairing are, while paused or
// ended; once ended only the owner may sign in to the dashboard.
import { randomUUID } from 'node:crypto'
import type { Kysely } from 'kysely'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createDb } from '../../src/db/kysely.js'
import type { DB } from '../../src/db/types.js'
import { reportSchedule } from '../../src/scheduler/queries.js'
import { runForShops } from '../../src/scheduler/run.js'
import { BROWSER, createTestApp, headersFor, pinLogin, type TestApp } from '../support/app.js'
import { factsFor, ownerPool, setFacts, shopDay } from '../support/billing.js'
import { kopiShop, type KopiShop } from '../support/kopi.js'
import { buildFullShop, publishMenu } from '../support/shops.js'
import { api } from '../support/menu.js'
import { appPool, ignoreIdleError, inTx } from '../support/pg.js'

let t: TestApp
let s: KopiShop
let worker: Kysely<DB>
const pool = appPool(2)
const owner = ownerPool()

beforeAll(async () => {
  t = await createTestApp()
  s = await kopiShop(t.app, 'enforce')
  worker = createDb(process.env['TEST_WORKER_DATABASE_URL'] ?? '', 1, ignoreIdleError)
})
afterAll(async () => {
  await t.close()
  await worker.destroy()
  await pool.end()
  await owner.end()
})
beforeEach(async () => {
  await setFacts(owner, s.tenantId, await factsFor(owner, s.tenantId, 'trial'))
})

const deviceToken = () => (s.as.cashier.kind === 'staff' ? s.as.cashier.deviceToken : '')
const cashierLogin = () => pinLogin(t.app, deviceToken(), s.users.cashier.id, s.users.cashier.pin)
const pair = (password = s.owner.password) =>
  t.app.inject({
    method: 'POST',
    url: '/v1/devices/pair',
    headers: { 'x-requested-with': 'zuru' },
    payload: { email: s.owner.email, password, device_name: `Kasir ${randomUUID().slice(0, 4)}` },
  })
const login = (email: string, password: string) =>
  t.app.inject({ method: 'POST', url: '/v1/auth/login', headers: BROWSER, payload: { email, password } })
const sell = () =>
  api(t.app, s.as.cashier, 'POST', '/v1/orders', {
    client_order_id: randomUUID(),
    order_type: 'takeaway',
    lines: [{ item_id: s.item.croissant, qty: 1 }],
    payments: [{ method: 'qris', amount: 24200 }],
  })
const staffList = async () =>
  (
    await t.app.inject({
      method: 'GET',
      url: '/v1/device/staff',
      headers: { 'x-device-token': deviceToken() },
    })
  ).json<{ subscription: { status: string; coverage_end: string | null } }>().subscription
const me = async (creds = s.as.owner) =>
  (await t.app.inject({ method: 'GET', url: '/v1/auth/me', headers: headersFor(creds) })).json<{
    subscription: Record<string, unknown>
  }>().subscription
const pinAttempts = () =>
  inTx(pool, s.tenantId, async (c) =>
    Number(
      (
        await c.query<{ n: string }>('select count(*) as n from pin_attempts where tenant_id = $1', [
          s.tenantId,
        ])
      ).rows[0]?.n,
    ),
  )
const errorCode = (res: { json: () => unknown }) => (res.json() as { error: { code: string } }).error.code

describe('trial and active', () => {
  it('everything works, and the summary says how long', async () => {
    expect((await cashierLogin()).statusCode).toBe(201)
    expect((await pair()).statusCode).toBe(201)
    expect(await staffList()).toEqual({ status: 'trial', coverage_end: await shopDay(owner, s.tenantId, 10) })
    expect(await me()).toMatchObject({
      status: 'trial',
      days_left: 10,
      days_until_pause: 25,
      days_until_end: 71,
    })

    await setFacts(owner, s.tenantId, { paid_until: await shopDay(owner, s.tenantId, 30) })
    expect(await me()).toMatchObject({ status: 'active', days_left: 30 })
    expect((await cashierLogin()).statusCode).toBe(201)
  })
})

describe('past due', () => {
  it('nothing is refused; the staff picker and the dashboard learn it', async () => {
    await setFacts(owner, s.tenantId, await factsFor(owner, s.tenantId, 'past_due'))
    expect((await cashierLogin()).statusCode).toBe(201)
    expect((await pair()).statusCode).toBe(201)
    expect((await staffList()).status).toBe('past_due')
    expect(await me()).toMatchObject({ status: 'past_due', days_left: -1, days_until_pause: 14 })
    expect(await me(s.as.manager)).toMatchObject({ status: 'past_due', days_until_pause: 14 })
  })
})

describe.each([
  ['paused by date', 'paused', 'SUBSCRIPTION_PAUSED'],
  ['ended by date', 'ended', 'SUBSCRIPTION_ENDED'],
] as const)('%s', (_, status, code) => {
  beforeEach(async () => {
    await setFacts(owner, s.tenantId, await factsFor(owner, s.tenantId, status))
  })

  it('refuses a new PIN login before checking the PIN, so no lockout is counted', async () => {
    const before = await pinAttempts()
    const res = await cashierLogin()
    expect(res.statusCode).toBe(403)
    expect(errorCode(res)).toBe(code)
    const wrong = await pinLogin(t.app, deviceToken(), s.users.cashier.id, '0000')
    expect(errorCode(wrong)).toBe(code)
    expect(await pinAttempts()).toBe(before)
    expect((await staffList()).status).toBe(status)
  })

  it('refuses pairing with the right credentials, and says nothing with the wrong ones', async () => {
    const res = await pair()
    expect(res.statusCode).toBe(403)
    expect(errorCode(res)).toBe(code)
    expect((await pair('not-the-password')).statusCode).toBe(401)
  })

  it('keeps an existing staff session working: orders, bootstrap, today', async () => {
    expect((await sell()).statusCode).toBe(201)
    const boot = await api(t.app, s.as.cashier, 'GET', '/v1/device/bootstrap')
    expect(boot.statusCode).toBe(200)
    expect(boot.json<{ subscription: { status: string } }>().subscription.status).toBe(status)
    expect((await api(t.app, s.as.cashier, 'GET', '/v1/orders/today')).statusCode).toBe(200)
  })

  it('lets the owner sign in to the dashboard', async () => {
    expect((await login(s.owner.email, s.owner.password)).statusCode).toBe(204)
    expect((await me()).status).toBe(status)
  })
})

describe('manager dashboard login', () => {
  const managerLogin = () => login(s.users.manager.email ?? '', s.users.manager.password ?? '')

  it('works while paused and is refused once ended', async () => {
    await setFacts(owner, s.tenantId, await factsFor(owner, s.tenantId, 'paused'))
    expect((await managerLogin()).statusCode).toBe(204)
    await setFacts(owner, s.tenantId, await factsFor(owner, s.tenantId, 'ended'))
    const res = await managerLogin()
    expect(res.statusCode).toBe(403)
    expect(errorCode(res)).toBe('SUBSCRIPTION_ENDED')
    expect((await login(s.users.manager.email ?? '', 'wrong-password-123')).statusCode).toBe(401)
  })
})

describe('operator pause and end', () => {
  it('a manual pause refuses at once, even with paid days left', async () => {
    await setFacts(owner, s.tenantId, {
      paid_until: await shopDay(owner, s.tenantId, 20),
      paused_manually_at: new Date(),
    })
    expect(errorCode(await cashierLogin())).toBe('SUBSCRIPTION_PAUSED')
    expect((await sell()).statusCode).toBe(201)
  })

  it('an operator end refuses with SUBSCRIPTION_ENDED', async () => {
    await setFacts(owner, s.tenantId, { ended_at: new Date() })
    expect(errorCode(await cashierLogin())).toBe('SUBSCRIPTION_ENDED')
  })
})

describe('free (D-102)', () => {
  it('nothing is refused, long after the trial', async () => {
    await setFacts(owner, s.tenantId, {
      ...(await factsFor(owner, s.tenantId, 'ended')),
      free_since: new Date(),
    })
    expect((await cashierLogin()).statusCode).toBe(201)
    expect((await pair()).statusCode).toBe(201)
    expect(await staffList()).toEqual({ status: 'free', coverage_end: null })
    expect(await me()).toMatchObject({ status: 'free', days_left: null, days_until_pause: null })
  })
})

describe('emails stop while paused or ended', () => {
  const lowStock = async () =>
    worker
      .selectFrom('outbox')
      .select('id')
      .where('tenant_id', '=', s.tenantId)
      .where('kind', '=', 'low_stock')
      .execute()
  // Croissants: one sale takes the stock to the threshold, which alerts once.
  const armCroissant = () =>
    inTx(pool, s.tenantId, (c) =>
      c.query(
        `update ingredients set low_stock_threshold = stock_qty - 1, low_stock_alerted_at = null
         where tenant_id = $1 and id = $2`,
        [s.tenantId, s.ing.croissant],
      ),
    )

  it('low-stock alerts', async () => {
    const before = (await lowStock()).length
    await setFacts(owner, s.tenantId, await factsFor(owner, s.tenantId, 'paused'))
    await armCroissant()
    expect((await sell()).statusCode).toBe(201)
    expect(await lowStock()).toHaveLength(before)

    await setFacts(owner, s.tenantId, await factsFor(owner, s.tenantId, 'trial'))
    await armCroissant()
    expect((await sell()).statusCode).toBe(201)
    expect(await lowStock()).toHaveLength(before + 1)
  })

  it('report emails, without using up the period', async () => {
    const rows = (await reportSchedule(t.db)).filter((r) => r.tenant_id === s.tenantId)
    const opts = { now: new Date(), dashboardUrl: 'https://app.test', onError: () => {} }
    await setFacts(owner, s.tenantId, await factsFor(owner, s.tenantId, 'ended'))
    const closed = await runForShops(t.db, rows, opts)
    // The daily summary is always due; the weekly one only early in the week.
    expect(closed.service_closed).toBeGreaterThanOrEqual(1)
    expect(closed).toMatchObject({ sent: 0, already_sent: 0, failed: 0 })
    await setFacts(owner, s.tenantId, await factsFor(owner, s.tenantId, 'trial'))
    const open = await runForShops(t.db, rows, opts)
    expect(open).toMatchObject({ service_closed: 0, already_sent: 0, failed: 0 })
    expect(open.sent + open.skipped_empty).toBe(closed.service_closed)
  })
})

// The status changes at the start of a business day, not at midnight (§19.2):
// with a cutoff of 2, between 00:00 and 02:00 it is still yesterday's business date.
describe('business-day boundary with a cutoff of 2', () => {
  const zoneWithLocalHour = (hour: number) => {
    let offset = (((hour - new Date().getUTCHours()) % 24) + 24) % 24
    if (offset > 14) offset -= 24
    // Etc/GMT signs are inverted: Etc/GMT-5 is UTC+5.
    return offset === 0 ? 'Etc/UTC' : `Etc/GMT${offset > 0 ? '-' : '+'}${Math.abs(offset)}`
  }
  const setZone = (zone: string) =>
    inTx(pool, s.tenantId, (c) =>
      c.query(`update tenants set timezone = $2, business_day_cutoff_hour = 2 where id = $1`, [
        s.tenantId,
        zone,
      ]),
    )
  // Coverage ended 15 calendar days ago (local date): paused by the calendar,
  // but only 14 business days ago while the business day hasn't started yet.
  const coverageEnded15LocalDaysAgo = async (zone: string) => {
    const { rows } = await owner.query<{ d: string }>(
      `select ((now() at time zone $1)::date - 15)::text as d`,
      [zone],
    )
    await setFacts(owner, s.tenantId, { trial_ends_at: rows[0]?.d ?? '' })
  }
  afterAll(() => setZone('Asia/Jakarta'))

  it('00:xx local: still past due (yesterday’s business date)', async () => {
    const zone = zoneWithLocalHour(0)
    await setZone(zone)
    await coverageEnded15LocalDaysAgo(zone)
    expect((await staffList()).status).toBe('past_due')
    expect((await cashierLogin()).statusCode).toBe(201)
  })

  it('03:xx local: the new business day has started, so paused', async () => {
    const zone = zoneWithLocalHour(3)
    await setZone(zone)
    await coverageEnded15LocalDaysAgo(zone)
    expect((await staffList()).status).toBe('paused')
    expect(errorCode(await cashierLogin())).toBe('SUBSCRIPTION_PAUSED')
  })
})

describe('the online menu (D-103)', () => {
  it('stays up while paused and after the shop has ended', async () => {
    const shop = await buildFullShop(t.app, pool, 'enforce-menu')
    const slug = await publishMenu(t.app, shop)
    for (const status of ['paused', 'ended'] as const) {
      await setFacts(owner, shop.tenantId, await factsFor(owner, shop.tenantId, status))
      const res = await t.app.inject({ method: 'GET', url: `/v1/public/menus/${slug}` })
      expect(res.statusCode, status).toBe(200)
    }
  })
})

// SPEC §19.7 (B2): billing reminders from the scheduler, end to end. Each goes
// out exactly once, also with two passes in parallel, to the owner only, and
// whatever the report email switches say. Read back as zuru_worker.
import type { Kysely } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createDb } from '../../src/db/kysely.js'
import type { DB } from '../../src/db/types.js'
import { reportSchedule } from '../../src/scheduler/queries.js'
import { runForShops } from '../../src/scheduler/run.js'
import { createTestApp, signupShop, type Shop, type TestApp } from '../support/app.js'
import { ownerPool, setFacts, shopDay } from '../support/billing.js'
import { appPool, ignoreIdleError, inTx } from '../support/pg.js'

let t: TestApp
let worker: Kysely<DB>
const pool = appPool(2)
const owner = ownerPool()
const errors: unknown[] = []

beforeAll(async () => {
  t = await createTestApp()
  worker = createDb(process.env['TEST_WORKER_DATABASE_URL'] ?? '', 1, ignoreIdleError)
})
afterAll(async () => {
  expect(errors).toEqual([])
  await t.close()
  await worker.destroy()
  await pool.end()
  await owner.end()
})

const pass = async (shop: Shop) =>
  runForShops(
    t.db,
    (await reportSchedule(t.db)).filter((r) => r.tenant_id === shop.tenantId),
    {
      now: new Date(),
      dashboardUrl: 'https://app.test',
      onError: (err) => errors.push(err),
    },
  )
const reminders = (shop: Shop) =>
  worker
    .selectFrom('outbox')
    .select(['to_addresses', 'subject', 'text', 'html'])
    .where('tenant_id', '=', shop.tenantId)
    .where('kind', '=', 'billing_reminder')
    .orderBy('created_at')
    .execute()
const reportsOff = (shop: Shop) =>
  inTx(pool, shop.tenantId, (c) =>
    c.query('update tenants set daily_summary_enabled = false, weekly_summary_enabled = false'),
  )

describe('trial ending', () => {
  it('goes out once, to the owner, with the reference code and the Langganan link', async () => {
    const shop = await signupShop(t.app, 'remind')
    await reportsOff(shop) // reminders don't depend on the report switches
    await setFacts(owner, shop.tenantId, { trial_ends_at: await shopDay(owner, shop.tenantId, 2) })

    expect(await pass(shop)).toMatchObject({ reminder_sent: 1, sent: 0, failed: 0 })
    expect(await pass(shop)).toMatchObject({ reminder_sent: 0, reminder_already_sent: 1 })
    const mail = await reminders(shop)
    expect(mail).toHaveLength(1)
    const [m] = mail
    expect(m?.to_addresses).toEqual([shop.owner.email.toLowerCase()])
    expect(m?.subject).toBe(`[ZuruPOS] Masa uji ${shop.marker} shop berakhir dalam 2 hari`)
    const code = await inTx(pool, shop.tenantId, async (c) => {
      const { rows } = await c.query<{ reference_code: string }>('select reference_code from subscriptions')
      return rows[0]?.reference_code ?? ''
    })
    for (const body of [m?.text ?? '', m?.html ?? '']) {
      expect(body).toContain(code)
      expect(body).toContain('https://app.test/billing')
      expect(body).toContain('Rp 120.000')
    }
  })

  it('exactly once with two passes in parallel', async () => {
    const shop = await signupShop(t.app, 'remind-par')
    await setFacts(owner, shop.tenantId, { trial_ends_at: await shopDay(owner, shop.tenantId, 3) })
    const [a, b] = await Promise.all([pass(shop), pass(shop)])
    expect(a.reminder_sent + b.reminder_sent).toBe(1)
    expect(a.reminder_already_sent + b.reminder_already_sent).toBe(1)
    expect(await reminders(shop)).toHaveLength(1)
  })

  it('starts over when the trial is extended', async () => {
    const shop = await signupShop(t.app, 'remind-ext')
    await setFacts(owner, shop.tenantId, { trial_ends_at: await shopDay(owner, shop.tenantId, 1) })
    await pass(shop)
    await setFacts(owner, shop.tenantId, { trial_ends_at: await shopDay(owner, shop.tenantId, 3) })
    await pass(shop)
    expect((await reminders(shop)).map((m) => m.subject)).toEqual([
      `[ZuruPOS] Masa uji ${shop.marker} shop berakhir dalam 1 hari`,
      `[ZuruPOS] Masa uji ${shop.marker} shop berakhir dalam 3 hari`,
    ])
  })
})

describe('the other reminders', () => {
  it.each([
    ['paid, ending in 5 days', { paid_until: 5 }, 'berakhir dalam 5 hari'],
    ['paid, ending today', { paid_until: 0 }, 'berakhir hari ini'],
    ['past due, day 1', { trial_ends_at: -1 }, 'belum dibayar'],
    ['past due, day 9', { trial_ends_at: -9 }, 'segera dijeda'],
    ['paused by date', { trial_ends_at: -15 }, 'dijeda'],
    ['ended by date', { trial_ends_at: -61 }, 'berakhir'],
  ] as const)('%s', async (_, offsets, subject) => {
    const shop = await signupShop(t.app, 'remind-any')
    const facts: Record<string, string> = {}
    for (const [key, n] of Object.entries(offsets)) facts[key] = await shopDay(owner, shop.tenantId, n)
    if (!('trial_ends_at' in facts)) facts['trial_ends_at'] = await shopDay(owner, shop.tenantId, -20)
    await setFacts(owner, shop.tenantId, facts)
    expect(await pass(shop)).toMatchObject({ reminder_sent: 1 })
    expect((await reminders(shop))[0]?.subject).toContain(subject)
  })

  it('in English for an owner who chose English', async () => {
    const shop = await signupShop(t.app, 'remind-en')
    await inTx(pool, shop.tenantId, (c) => c.query(`update users set locale = 'en' where role = 'owner'`))
    await setFacts(owner, shop.tenantId, { trial_ends_at: await shopDay(owner, shop.tenantId, 2) })
    await pass(shop)
    expect((await reminders(shop))[0]?.subject).toBe(`[ZuruPOS] ${shop.marker} shop's trial ends in 2 days`)
  })
})

describe('no reminder', () => {
  it.each([
    ['mid-trial', { trial_ends_at: 10 }, {}],
    ['open-ended free, long after the trial', { trial_ends_at: -30 }, { free_since: new Date() }],
    ['paused by the operator', { trial_ends_at: 2 }, { paused_manually_at: new Date() }],
    ['ended by the operator', { trial_ends_at: 2 }, { ended_at: new Date() }],
  ] as const)('%s', async (_, offsets, extra) => {
    const shop = await signupShop(t.app, 'remind-none')
    await setFacts(owner, shop.tenantId, {
      trial_ends_at: await shopDay(owner, shop.tenantId, offsets.trial_ends_at),
      ...extra,
    })
    expect(await pass(shop)).toMatchObject({ reminder_sent: 0, reminder_already_sent: 0, failed: 0 })
    expect(await reminders(shop)).toEqual([])
  })
})

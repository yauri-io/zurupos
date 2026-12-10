// SPEC §19.8 (B3): every operator action writes one billing event with the
// facts before and after, and lands the shop in the right status. Late payment
// keeps the anchor, payment during the trial extends from the trial's end, and
// payment after the end reactivates from today.
import type { Kysely } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createDb } from '../../src/db/kysely.js'
import type { DB } from '../../src/db/types.js'
import { addDays } from '../../src/domain/subscription-status.js'
import {
  APP_HEADERS,
  createTestApp,
  headersFor,
  signupShop,
  type Shop,
  type TestApp,
} from '../support/app.js'
import { factsFor, ownerPool, setFacts, shopDay } from '../support/billing.js'
import { FACTORIES } from '../support/factories.js'
import { phonePhoto } from '../support/images.js'
import { appPool, ignoreIdleError, inTx, insertRow } from '../support/pg.js'
import { buildFullShop, publishMenu } from '../support/shops.js'
import { createOpsApp, makeOperator, opLogin, type OpsApp } from '../support/operator.js'

let ops: OpsApp
let t: TestApp
let headers: Record<string, string>
let worker: Kysely<DB>
const owner = ownerPool()
const app = appPool(2)

beforeAll(async () => {
  ops = await createOpsApp()
  t = await createTestApp()
  headers = await opLogin(ops.app, await makeOperator(owner, ops.config))
  worker = createDb(process.env['TEST_WORKER_DATABASE_URL'] ?? '', 1, ignoreIdleError)
})
afterAll(async () => {
  await ops.close()
  await t.close()
  await worker.destroy()
  await owner.end()
  await app.end()
})

type Detail = {
  shop: Record<string, unknown> & { status: string; paid_until: string | null; trial_ends_at: string }
  menu_published: boolean
  daily: unknown[]
  events: {
    kind: string
    before: Record<string, unknown> | null
    after: Record<string, unknown>
    receipt_number: string | null
    by_operator: boolean
    reason_public: string | null
    note_internal: string | null
  }[]
  claims: { id: string; status: string }[]
}
const detail = async (id: string) =>
  (await ops.app.inject({ method: 'GET', url: `/op/v1/shops/${id}`, headers })).json<Detail>()
const act = (id: string, action: string, payload: object) =>
  ops.app.inject({ method: 'POST', url: `/op/v1/shops/${id}/${action}`, headers, payload })
const ok = async (id: string, action: string, payload: object) => {
  const res = await act(id, action, payload)
  expect(res.statusCode, res.body).toBe(200)
  return res.json<Detail>()
}
const notices = (shop: Shop) =>
  worker
    .selectFrom('outbox')
    .select(['subject', 'text', 'to_addresses'])
    .where('tenant_id', '=', shop.tenantId)
    .where('kind', '=', 'billing_notice')
    .orderBy('created_at')
    .execute()
const fresh = (label: string) => signupShop(t.app, label)

describe('Toko and Detail toko', () => {
  it('lists billing facts, owner contact and usage, never sales', async () => {
    const shop = await fresh('ops-list')
    const res = await ops.app.inject({ method: 'GET', url: '/op/v1/shops?status=trial', headers })
    const row = res.json<{ shops: Record<string, unknown>[] }>().shops.find((s) => s['id'] === shop.tenantId)
    expect(row).toMatchObject({ status: 'trial', owner_email: shop.owner.email.toLowerCase(), orders_7d: 0 })
    expect(Object.keys(row ?? {}).filter((k) => /total|sales|amount|price|item/.test(k))).toEqual([])
    const d = await detail(shop.tenantId)
    expect(d.daily).toHaveLength(30)
    expect(d.events.map((e) => e.kind)).toEqual(['trial_started'])
  })
})

describe('add free days', () => {
  it('extends the trial while nothing is paid beyond it, with a reason', async () => {
    const shop = await fresh('ops-days')
    const before = await detail(shop.tenantId)
    expect((await act(shop.tenantId, 'add-days', { days: 7 })).statusCode).toBe(400)
    const d = await ok(shop.tenantId, 'add-days', {
      days: 7,
      reason_public: 'Masa uji diperpanjang 7 hari',
      note_internal: 'Teman',
    })
    expect(d.shop.trial_ends_at).toBe(addDays(before.shop.trial_ends_at, 7))
    expect(d.events[0]).toMatchObject({
      kind: 'days_added',
      by_operator: true,
      reason_public: 'Masa uji diperpanjang 7 hari',
      note_internal: 'Teman',
      before: { trial_ends_at: before.shop.trial_ends_at },
      after: { trial_ends_at: addDays(before.shop.trial_ends_at, 7) },
    })
  })

  it('extends the paid period once there is one', async () => {
    const shop = await fresh('ops-days-paid')
    const paid = await shopDay(owner, shop.tenantId, 40)
    await setFacts(owner, shop.tenantId, { paid_until: paid })
    const d = await ok(shop.tenantId, 'add-days', { days: 3, reason_public: 'Maaf, server sempat mati' })
    expect(d.shop.paid_until).toBe(addDays(paid, 3))
  })
})

describe('record payment', () => {
  const pay = (id: string, extra: object = {}) =>
    ok(id, 'record-payment', {
      months: 1,
      amount: 120000,
      paid_on: new Date().toISOString().slice(0, 10),
      bank_reference: 'BCA 123',
      ...extra,
    })

  it('during the trial: extends from the trial’s end; kuitansi to the owner', async () => {
    const shop = await fresh('ops-pay-trial')
    const trialEnd = (await detail(shop.tenantId)).shop.trial_ends_at
    const d = await pay(shop.tenantId, { paid_on: await shopDay(owner, shop.tenantId) })
    const start = addDays(trialEnd, 1)
    const { rows } = await owner.query<{ d: string }>(
      `select (($1::date + interval '1 month')::date - 1)::text as d`,
      [start],
    )
    expect(d.shop.paid_until).toBe(rows[0]?.d)
    expect(d.shop.status).toBe('active')
    const e = d.events[0]
    expect(e).toMatchObject({
      kind: 'payment_recorded',
      before: { paid_until: null },
      after: { paid_until: rows[0]?.d },
    })
    expect(e?.receipt_number).toMatch(/^ZR-20[0-9]{2}-[0-9]{5}$/)
    const [mail] = await notices(shop)
    expect(mail?.to_addresses).toEqual([shop.owner.email.toLowerCase()])
    expect(mail?.subject).toContain(e?.receipt_number ?? 'x')
    expect(mail?.text).toContain('Rp 120.000')
    expect(mail?.text).toContain('bukan faktur pajak')
  })

  it('late: from where coverage ended, so paying late saves nothing', async () => {
    const shop = await fresh('ops-pay-late')
    await setFacts(owner, shop.tenantId, await factsFor(owner, shop.tenantId, 'past_due'))
    const coverageEnd = await shopDay(owner, shop.tenantId, -1)
    const d = await pay(shop.tenantId)
    const { rows } = await owner.query<{ d: string }>(
      `select (($1::date + interval '1 month')::date - 1)::text as d`,
      [addDays(coverageEnd, 1)],
    )
    expect(d.shop.paid_until).toBe(rows[0]?.d)
    expect(d.shop.status).toBe('active')
  })

  it('after the end: reactivated from today', async () => {
    const shop = await fresh('ops-pay-ended')
    await setFacts(owner, shop.tenantId, {
      ...(await factsFor(owner, shop.tenantId, 'ended')),
      ended_at: new Date(),
    })
    const today = await shopDay(owner, shop.tenantId)
    const d = await pay(shop.tenantId, { months: 12, amount: 1200000 })
    const { rows } = await owner.query<{ d: string }>(
      `select (($1::date + interval '12 months')::date - 1)::text as d`,
      [today],
    )
    expect(d.shop).toMatchObject({ status: 'active', paid_until: rows[0]?.d, ended_at: null })
    expect(d.events[0]?.kind).toBe('reactivated')
  })

  it('numbers kuitansi one after another', async () => {
    const shop = await fresh('ops-pay-twice')
    const a = (await pay(shop.tenantId)).events[0]?.receipt_number ?? ''
    const b = (await pay(shop.tenantId)).events[0]?.receipt_number ?? ''
    expect(Number(b.slice(-5))).toBe(Number(a.slice(-5)) + 1)
  })

  it('is refused for an open-ended free shop and for a future transfer date', async () => {
    const shop = await fresh('ops-pay-free')
    expect(
      (await act(shop.tenantId, 'record-payment', { months: 1, amount: 120000, paid_on: '2099-01-01' }))
        .statusCode,
    ).toBe(400)
    await setFacts(owner, shop.tenantId, { free_since: new Date() })
    expect(
      (await act(shop.tenantId, 'record-payment', { months: 1, amount: 120000, paid_on: '2026-12-01' }))
        .statusCode,
    ).toBe(409)
  })
})

describe('claims', () => {
  const claimFor = async (shop: Shop) => {
    const id = crypto.randomUUID()
    const userId = await inTx(
      app,
      shop.tenantId,
      async (c) =>
        (await c.query<{ id: string }>(`select id from users where role = 'owner'`)).rows[0]?.id ?? '',
    )
    await inTx(app, shop.tenantId, (c) =>
      insertRow(c, 'payment_claims', {
        ...FACTORIES.payment_claims({ tenant: shop.tenantId, marker: 'x', users: userId }),
        id,
      }),
    )
    return id
  }

  it('Terima: record payment with the claim accepts it, once', async () => {
    const shop = await fresh('ops-claim-ok')
    const claimId = await claimFor(shop)
    const queue = (await ops.app.inject({ method: 'GET', url: '/op/v1/claims', headers })).json<{
      claims: { id: string; shop_name: string }[]
    }>()
    expect(queue.claims.map((c) => c.id)).toContain(claimId)
    const payment = { months: 1, amount: 120000, paid_on: '2026-12-01', claim_id: claimId }
    const d = await ok(shop.tenantId, 'record-payment', payment)
    expect(d.claims[0]).toMatchObject({ id: claimId, status: 'accepted' })
    expect((await act(shop.tenantId, 'record-payment', payment)).statusCode).toBe(409)
  })

  it('Tolak: needs a public reason, emails the owner, and frees the slot for a new claim', async () => {
    const shop = await fresh('ops-claim-no')
    const claimId = await claimFor(shop)
    const reject = (payload: object) =>
      ops.app.inject({ method: 'POST', url: `/op/v1/claims/${claimId}/reject`, headers, payload })
    expect((await reject({})).statusCode).toBe(400)
    expect((await reject({ reason_public: 'Nominal tidak ditemukan di mutasi' })).statusCode).toBe(200)
    expect((await reject({ reason_public: 'lagi' })).statusCode).toBe(409)
    const d = await detail(shop.tenantId)
    expect(d.claims[0]?.status).toBe('rejected')
    expect(d.events[0]).toMatchObject({
      kind: 'claim_rejected',
      reason_public: 'Nominal tidak ditemukan di mutasi',
    })
    expect((await notices(shop))[0]?.text).toContain('Nominal tidak ditemukan di mutasi')
    await claimFor(shop)
  })

  it('streams the receipt photo from the private store', async () => {
    const shop = await fresh('ops-claim-photo')
    const boundary = '----opsproof'
    const field = (n: string, v: string) =>
      `--${boundary}\r\nContent-Disposition: form-data; name="${n}"\r\n\r\n${v}\r\n`
    const payload = Buffer.concat([
      Buffer.from(
        field('months', '1') +
          field('transferred_on', await shopDay(owner, shop.tenantId)) +
          field('sender_name', 'Rina') +
          field('sender_bank', 'BCA'),
      ),
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="proof"; filename="b.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`,
      ),
      await phonePhoto(),
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ])
    const res = await t.app.inject({
      method: 'POST',
      url: '/v1/billing/claims',
      headers: {
        ...APP_HEADERS,
        ...headersFor({ kind: 'dashboard', cookie: shop.ownerCookie }),
        'content-type': `multipart/form-data; boundary=${boundary}`,
      },
      payload,
    })
    expect(res.statusCode, res.body).toBe(201)
    const claim = (await detail(shop.tenantId)).claims[0]
    const proof = await ops.app.inject({
      method: 'GET',
      url: `/op/v1/claims/${claim?.id ?? ''}/proof`,
      headers,
    })
    expect(proof.statusCode).toBe(200)
    expect(proof.headers['content-type']).toBe('image/webp')
    expect(proof.headers['cache-control']).toBe('private, no-store')
    expect(proof.rawPayload.subarray(8, 12).toString('latin1')).toBe('WEBP')
  })
})

describe('pause, resume, end', () => {
  it('a pause takes effect at once with a public reason, and resumes', async () => {
    const shop = await fresh('ops-pause')
    expect((await act(shop.tenantId, 'pause', {})).statusCode).toBe(400)
    expect((await ok(shop.tenantId, 'pause', { reason_public: 'Laporan penyalahgunaan' })).shop.status).toBe(
      'paused',
    )
    expect((await act(shop.tenantId, 'pause', { reason_public: 'lagi' })).statusCode).toBe(409)
    expect((await notices(shop))[0]?.subject).toContain('dijeda')
    expect((await ok(shop.tenantId, 'resume', {})).shop.status).toBe('trial')
  })

  it('an end needs the shop’s name typed, and tells the owner the deletion date', async () => {
    const shop = await fresh('ops-end')
    expect((await act(shop.tenantId, 'end', { confirm_name: 'wrong' })).statusCode).toBe(400)
    const d = await ok(shop.tenantId, 'end', {
      confirm_name: `${shop.marker} shop`,
      reason_public: 'Permintaan pemilik',
    })
    expect(d.shop.status).toBe('ended')
    expect(d.shop['delete_after']).toBe(await shopDay(owner, shop.tenantId, 30))
    expect((await notices(shop))[0]?.text).toContain('dihapus setelah')
  })
})

describe('free (D-102) and the other actions', () => {
  it('make free, then end free from today', async () => {
    const shop = await fresh('ops-free')
    await setFacts(owner, shop.tenantId, await factsFor(owner, shop.tenantId, 'paused'))
    const d = await ok(shop.tenantId, 'free', { free_until: null, reason_public: 'Promo 5 toko pertama' })
    expect(d.shop).toMatchObject({ status: 'free', coverage_end: null, free: true, free_until: null })
    expect(d.events[0]?.kind).toBe('free_started')
    const ended = await ok(shop.tenantId, 'end-free', {})
    expect(ended.shop).toMatchObject({ status: 'free', free_until: await shopDay(owner, shop.tenantId) })
    expect(ended.events[0]?.kind).toBe('free_ended')
  })

  it('a dated free period, and correcting the dates', async () => {
    const shop = await fresh('ops-free-dated')
    const until = await shopDay(owner, shop.tenantId, 90)
    expect(
      (await ok(shop.tenantId, 'free', { free_until: until, reason_public: 'Gratis 3 bulan' })).shop,
    ).toMatchObject({
      status: 'free',
      coverage_end: until,
    })
    const d = await ok(shop.tenantId, 'correct-dates', {
      trial_ends_at: await shopDay(owner, shop.tenantId, 2),
      paid_until: null,
      reason_public: 'Tanggal masa uji salah',
    })
    expect(d.events[0]).toMatchObject({ kind: 'dates_corrected', reason_public: 'Tanggal masa uji salah' })
  })

  it('the yearly offer, logged', async () => {
    const shop = await fresh('ops-yearly')
    expect((await ok(shop.tenantId, 'yearly', { offered: true })).shop['yearly_offered']).toBe(true)
    const { rows } = await owner.query(`select action from operator_log where tenant_id = $1`, [
      shop.tenantId,
    ])
    expect(rows).toEqual([{ action: 'yearly_offered' }])
  })

  it('takes an online menu down (D-103)', async () => {
    const full = await buildFullShop(t.app, app, 'ops-menu')
    const slug = await publishMenu(t.app, full)
    expect((await t.app.inject({ method: 'GET', url: `/v1/public/menus/${slug}` })).statusCode).toBe(200)
    expect((await ok(full.tenantId, 'unpublish-menu', {})).menu_published).toBe(false)
    expect((await t.app.inject({ method: 'GET', url: `/v1/public/menus/${slug}` })).statusCode).toBe(404)
  })

  it('an unknown shop is 404', async () => {
    expect(
      (await act('00000000-0000-4000-8000-000000000000', 'pause', { reason_public: 'x' })).statusCode,
    ).toBe(404)
  })
})

describe('Ringkasan', () => {
  it('counts shops per status and lists what needs acting on', async () => {
    const res = await ops.app.inject({ method: 'GET', url: '/op/v1/summary', headers })
    expect(res.statusCode).toBe(200)
    const s = res.json<{
      counts: Record<string, number>
      claims_waiting: number
      paid_this_month: { shops: number; rupiah: number }
    }>()
    expect(Object.keys(s.counts).sort()).toEqual(['active', 'ended', 'free', 'past_due', 'paused', 'trial'])
    expect(s.counts['active']).toBeGreaterThan(0)
    expect(s.paid_this_month.rupiah).toBeGreaterThanOrEqual(120000)
  })
})

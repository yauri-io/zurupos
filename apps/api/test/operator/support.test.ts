// SPEC §20.4, §20.5: *Buka toko* (a 60-second single-use link, only while the
// owner's grant is on), *Minta akses* / *Minta perpanjangan* (an email to the
// owner, once per shop per 24 hours), the console's support fields, and the
// handoff cleanup.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  createTestApp,
  expectStatus,
  headersFor,
  latestEmailTo,
  sessionCookie,
  signupShop,
  type Shop,
  type TestApp,
} from '../support/app.js'
import { factsFor, ownerPool, setFacts } from '../support/billing.js'
import { createOpsApp, makeOperator, opLogin, type OpsApp } from '../support/operator.js'
import { inTx, operatorPool } from '../support/pg.js'
import { enterSupportRaw, grantSupport, makeHandoff, makeSupportOperator } from '../support/support-access.js'
import { deleteOldHandoffs } from '../../src/operator/modules/support/queries.js'

let ops: OpsApp
let t: TestApp
let headers: Record<string, string>
let operatorEmail = ''
const owner = ownerPool()
const opPool = operatorPool(1)

beforeAll(async () => {
  ops = await createOpsApp()
  t = await createTestApp()
  const op = await makeOperator(owner, ops.config)
  operatorEmail = op.email
  headers = await opLogin(ops.app, op)
})
afterAll(async () => {
  await ops.close()
  await t.close()
  await owner.end()
  await opPool.end()
})

const post = (shop: Shop, action: 'open' | 'request') =>
  ops.app.inject({
    method: 'POST',
    url: `/op/v1/shops/${shop.tenantId}/support/${action}`,
    headers,
    payload: {},
  })

type Detail = {
  shop: { support_until: string | null }
  support: {
    active_until: string | null
    requested_at: string | null
    grants: { expires_at: string; revoked_at: string | null }[]
  }
}
const detail = async (shop: Shop) =>
  expectStatus(
    await ops.app.inject({ method: 'GET', url: `/op/v1/shops/${shop.tenantId}`, headers }),
    200,
  ).json<Detail>()

describe('Buka toko', () => {
  it('only while a grant is on; the link’s fragment works once and opens a support session', async () => {
    const shop = await signupShop(t.app, 'open')
    const none = await post(shop, 'open')
    expect(none.statusCode).toBe(409)
    expect(none.json()).toMatchObject({ error: { details: { reason: 'support_inactive' } } })

    await grantSupport(t.app, shop, 3)
    const { url } = expectStatus(await post(shop, 'open'), 200).json<{ url: string }>()
    const link = new URL(url)
    expect(`${link.origin}${link.pathname}`).toBe('https://app.zurupos.test/support/masuk')
    expect(link.search).toBe('')
    const token = link.hash.slice(1)
    const entered = expectStatus(await enterSupportRaw(t.app, token), 204)
    const me = expectStatus(
      await t.app.inject({
        method: 'GET',
        url: '/v1/auth/me',
        headers: headersFor({ kind: 'dashboard', cookie: sessionCookie(entered) }),
      }),
      200,
    ).json<{ tenant: { id: string }; session: { support: { operator_name: string } } }>()
    expect(me.tenant.id).toBe(shop.tenantId)
    // An operator without a name shows as the part of the email before the @ (D-106).
    expect(me.session.support.operator_name).toBe(operatorEmail.split('@')[0])
    expect((await enterSupportRaw(t.app, token)).statusCode).toBe(400)
  })

  it('an unknown shop is 404; a revoked grant closes the door again', async () => {
    const res = await ops.app.inject({
      method: 'POST',
      url: `/op/v1/shops/${crypto.randomUUID()}/support/open`,
      headers,
      payload: {},
    })
    expect(res.statusCode).toBe(404)
    const shop = await signupShop(t.app, 'open-off')
    await grantSupport(t.app, shop, 1)
    expectStatus(
      await t.app.inject({
        method: 'POST',
        url: '/v1/support-access/revoke',
        headers: headersFor({ kind: 'dashboard', cookie: shop.ownerCookie }),
      }),
      200,
    )
    expect((await post(shop, 'open')).statusCode).toBe(409)
  })

  it('the console shows when access ends, and the grant history (dates only)', async () => {
    const shop = await signupShop(t.app, 'card')
    expect((await detail(shop)).support).toEqual({ active_until: null, requested_at: null, grants: [] })
    const granted = (await grantSupport(t.app, shop, 7)).json<{ grant: { expires_at: string } }>()
    const d = await detail(shop)
    expect(d.support.active_until).toBe(granted.grant.expires_at)
    expect(d.shop.support_until).toBe(granted.grant.expires_at)
    expect(d.support.grants).toEqual([{ expires_at: granted.grant.expires_at, revoked_at: null }])
    const list = expectStatus(
      await ops.app.inject({ method: 'GET', url: '/op/v1/shops', headers }),
      200,
    ).json<{
      shops: { id: string; support_until: string | null }[]
    }>()
    expect(list.shops.find((s) => s.id === shop.tenantId)?.support_until).toBe(granted.grant.expires_at)
  })
})

describe('Minta akses', () => {
  it('emails the owner what support can and can’t do, once per 24 hours', async () => {
    const shop = await signupShop(t.app, 'ask')
    const { link } = expectStatus(await post(shop, 'request'), 200).json<{ link: string }>()
    expect(link).toBe('https://app.zurupos.test/settings#bantuan')
    const email = await latestEmailTo(shop.owner.email)
    expect(email?.kind).toBe('support_request')
    expect(email?.subject).toContain('minta akses bantuan')
    expect(email?.text).toContain(link)
    expect(email?.text).toContain('tidak bisa')
    expect((await detail(shop)).support.requested_at).not.toBeNull()

    const again = await post(shop, 'request')
    expect(again.statusCode).toBe(429)

    // A day later the operator may ask again; with access on, it asks for more time.
    await inTx(owner, null, (c) =>
      c.query(`update operator_log set created_at = now() - interval '25 hours' where tenant_id = $1`, [
        shop.tenantId,
      ]),
    )
    await grantSupport(t.app, shop, 1)
    expectStatus(await post(shop, 'request'), 200)
    expect((await latestEmailTo(shop.owner.email))?.subject).toContain('perpanjangan')
  })

  it('two requests at once send one email', async () => {
    const shop = await signupShop(t.app, 'ask-race')
    const results = await Promise.all([post(shop, 'request'), post(shop, 'request'), post(shop, 'request')])
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 429, 429])
  })

  it('not for an ended shop', async () => {
    const shop = await signupShop(t.app, 'ask-ended')
    await setFacts(owner, shop.tenantId, await factsFor(owner, shop.tenantId, 'ended'))
    const res = await post(shop, 'request')
    expect(res.statusCode).toBe(409)
    expect(res.json()).toMatchObject({ error: { details: { reason: 'ended' } } })
  })
})

describe('credentials stay apart', () => {
  it('a tenant cookie means nothing to the operator API, and an operator cookie nothing to the tenant API', async () => {
    const shop = await signupShop(t.app, 'apart')
    const tenantCookie = headersFor({ kind: 'dashboard', cookie: shop.ownerCookie })
    const asTenant = await ops.app.inject({
      method: 'POST',
      url: `/op/v1/shops/${shop.tenantId}/support/open`,
      headers: { ...tenantCookie, 'x-requested-with': 'zuru-ops', origin: ops.config.origin },
      payload: {},
    })
    expect(asTenant.statusCode).toBe(401)
    const asOperator = await t.app.inject({
      method: 'GET',
      url: '/v1/support-access',
      headers: { ...headers, 'x-requested-with': 'zuru' },
    })
    expect(asOperator.statusCode).toBe(401)
  })
})

describe('handoff cleanup', () => {
  it('deletes handoffs a day past their expiry and keeps the rest', async () => {
    const shop = await signupShop(t.app, 'clean')
    const operator = await makeSupportOperator(owner, 'Cleaner')
    await makeHandoff(opPool, shop.tenantId, operator, -2 * 86_400)
    await makeHandoff(opPool, shop.tenantId, operator, 60)
    await deleteOldHandoffs(ops.db)
    const left = await inTx(owner, null, async (c) =>
      (
        await c.query<{ fresh: boolean }>(
          `select expires_at > now() as fresh from support_handoffs where tenant_id = $1`,
          [shop.tenantId],
        )
      ).rows.map((r) => r.fresh),
    )
    expect(left).toEqual([true])
  })
})

// SPEC §20.2: the owner grants, extends (capped at 30 days ahead) and turns off
// support access; managers and staff can't; an ended shop can't grant.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  createManager,
  createTestApp,
  dashboardLogin,
  expectStatus,
  headersFor,
  signupShop,
  type Shop,
  type TestApp,
} from '../support/app.js'
import { factsFor, ownerPool, setFacts } from '../support/billing.js'
import { appPool, inTx, operatorPool } from '../support/pg.js'
import {
  grantSupport,
  makeSupportOperator,
  openSupport,
  supportCall,
  type SupportOperator,
} from '../support/support-access.js'

type Access = {
  grant: { id: string; starts_at: string; expires_at: string; granted_by: string } | null
  can_grant: boolean
  sessions: { operator_name: string; started_at: string; ended_at: string }[]
}

let t: TestApp
const app = appPool(1)
const owner = ownerPool(1)
const ops = operatorPool(1)
let operator: SupportOperator

beforeAll(async () => {
  t = await createTestApp()
  operator = await makeSupportOperator(owner, 'Rina')
})
afterAll(async () => {
  await t.close()
  await Promise.all([app.end(), owner.end(), ops.end()])
})

const DAY = 86_400_000
const daysAhead = (iso: string) => (new Date(iso).getTime() - Date.now()) / DAY
const access = async (shop: Shop) => expectStatus(await supportCall(t.app, shop, ''), 200).json<Access>()
const auditActions = (shop: Shop) =>
  inTx(app, shop.tenantId, async (c) => {
    const { rows } = await c.query<{ action: string; data: Record<string, unknown> }>(
      `select action, data from audit_log where tenant_id = $1 and action like 'support.%' order by created_at, id`,
      [shop.tenantId],
    )
    return rows
  })

describe('grant', () => {
  it.each([1, 3, 7, 14, 30])('%i days from now, with an audit entry', async (days) => {
    const shop = await signupShop(t.app, `g${days}`)
    expect((await access(shop)).grant).toBeNull()
    const res = (await grantSupport(t.app, shop, days)).json<Access>()
    expect(res.grant?.granted_by).toBe(shop.owner.name)
    expect(daysAhead(res.grant?.expires_at ?? '')).toBeCloseTo(days, 2)
    const [entry] = await auditActions(shop)
    expect(entry).toMatchObject({ action: 'support.grant', data: { days } })
  })

  it('only the listed lengths', async () => {
    const shop = await signupShop(t.app, 'g-bad')
    for (const days of [0, 2, 31, 90]) {
      expect((await supportCall(t.app, shop, 'grant', { days })).statusCode, String(days)).toBe(400)
    }
  })

  it('is refused while a grant is on (extend instead)', async () => {
    const shop = await signupShop(t.app, 'g-twice')
    await grantSupport(t.app, shop, 3)
    const again = await supportCall(t.app, shop, 'grant', { days: 7 })
    expect(again.statusCode).toBe(409)
    expect(again.json()).toMatchObject({ error: { code: 'CONFLICT', details: { reason: 'support_active' } } })
  })

  it('two grants at once make one', async () => {
    const shop = await signupShop(t.app, 'g-race')
    const results = await Promise.all(
      Array.from({ length: 5 }, () => supportCall(t.app, shop, 'grant', { days: 1 })),
    )
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409, 409, 409, 409])
    const live = await inTx(app, shop.tenantId, async (c) =>
      Number(
        (
          await c.query<{ n: string }>(
            `select count(*) n from support_grants where revoked_at is null and expires_at > now()`,
          )
        ).rows[0]?.n,
      ),
    )
    expect(live).toBe(1)
  })

  it('is refused once the shop has ended (any other status may grant)', async () => {
    const ended = await signupShop(t.app, 'g-ended')
    await setFacts(owner, ended.tenantId, await factsFor(owner, ended.tenantId, 'ended'))
    expect((await access(ended)).can_grant).toBe(false)
    const res = await supportCall(t.app, ended, 'grant', { days: 1 })
    expect(res.statusCode).toBe(403)
    expect(res.json()).toMatchObject({ error: { code: 'SUBSCRIPTION_ENDED' } })

    for (const status of ['past_due', 'paused'] as const) {
      const shop = await signupShop(t.app, `g-${status}`)
      await setFacts(owner, shop.tenantId, await factsFor(owner, shop.tenantId, status))
      expect((await supportCall(t.app, shop, 'grant', { days: 1 })).statusCode, status).toBe(200)
    }
  })
})

describe('extend', () => {
  it('adds days to the end, never past 30 days from now', async () => {
    const shop = await signupShop(t.app, 'x')
    await grantSupport(t.app, shop, 7)
    const plus3 = (await supportCall(t.app, shop, 'extend', { days: 3 })).json<Access>()
    expect(daysAhead(plus3.grant?.expires_at ?? '')).toBeCloseTo(10, 2)
    const plus30 = (await supportCall(t.app, shop, 'extend', { days: 30 })).json<Access>()
    expect(daysAhead(plus30.grant?.expires_at ?? '')).toBeCloseTo(30, 2)
    const again = (await supportCall(t.app, shop, 'extend', { days: 14 })).json<Access>()
    expect(daysAhead(again.grant?.expires_at ?? '')).toBeCloseTo(30, 2)
    const entries = await auditActions(shop)
    expect(entries.map((e) => e.action)).toEqual([
      'support.grant',
      'support.extend',
      'support.extend',
      'support.extend',
    ])
    expect(entries[1]?.data).toMatchObject({ days: 3 })
    expect(typeof entries[1]?.data['previous_expires_at']).toBe('string')
  })

  it('is refused when no grant is on (grant instead), and with other lengths', async () => {
    const shop = await signupShop(t.app, 'x-none')
    const res = await supportCall(t.app, shop, 'extend', { days: 3 })
    expect(res.statusCode).toBe(409)
    expect(res.json()).toMatchObject({ error: { details: { reason: 'support_inactive' } } })
    await grantSupport(t.app, shop, 1)
    expect((await supportCall(t.app, shop, 'extend', { days: 1 })).statusCode).toBe(400)
  })

  it('is refused for an expired grant', async () => {
    const shop = await signupShop(t.app, 'x-expired')
    await grantSupport(t.app, shop, 1)
    await inTx(owner, shop.tenantId, (c) =>
      c.query(
        `update support_grants set starts_at = now() - interval '2 days', expires_at = now() - interval '1 minute'`,
      ),
    )
    expect((await supportCall(t.app, shop, 'extend', { days: 3 })).statusCode).toBe(409)
    expect((await access(shop)).grant).toBeNull()
  })
})

describe('turn off', () => {
  it('revokes the grant and every open support session, which is refused on its next request', async () => {
    const shop = await signupShop(t.app, 'off')
    const support = await openSupport(t.app, ops, shop, operator)
    expect(
      (await t.app.inject({ method: 'GET', url: '/v1/items', headers: headersFor(support) })).statusCode,
    ).toBe(200)
    const res = expectStatus(await supportCall(t.app, shop, 'revoke'), 200).json<Access>()
    expect(res.grant).toBeNull()
    expect(res.sessions).toHaveLength(1)
    const next = await t.app.inject({ method: 'GET', url: '/v1/items', headers: headersFor(support) })
    expect(next.statusCode).toBe(401)
    expect((await auditActions(shop)).map((e) => e.action)).toEqual([
      'support.grant',
      'support.session_start',
      'support.revoke',
    ])
    // Nothing on: still fine, nothing written.
    expectStatus(await supportCall(t.app, shop, 'revoke'), 200)
    expect(await auditActions(shop)).toHaveLength(3)
  })

  it('a grant revoked behind the session’s back still ends it (the grant is checked every request)', async () => {
    const shop = await signupShop(t.app, 'off-db')
    const support = await openSupport(t.app, ops, shop, operator)
    await inTx(owner, shop.tenantId, (c) =>
      c.query(`update support_grants set revoked_at = now(), revoked_by_user_id = $1`, [shop.owner.id]),
    )
    const next = await t.app.inject({ method: 'GET', url: '/v1/items', headers: headersFor(support) })
    expect(next.statusCode).toBe(401)
  })
})

describe('who', () => {
  it('owner only: managers get 403 on every support-access route, and see the banner', async () => {
    const shop = await signupShop(t.app, 'who')
    const manager = await createManager(t.app, shop)
    const cookie = await dashboardLogin(t.app, manager.email ?? '', manager.password ?? '')
    const headers = headersFor({ kind: 'dashboard', cookie })
    for (const [method, url] of [
      ['GET', '/v1/support-access'],
      ['POST', '/v1/support-access/grant'],
      ['POST', '/v1/support-access/extend'],
      ['POST', '/v1/support-access/revoke'],
    ] as const) {
      const res = await t.app.inject({
        method,
        url,
        headers,
        ...(method === 'POST' ? { payload: { days: 3 } } : {}),
      })
      expect(res.statusCode, url).toBe(403)
    }
    const me = () =>
      t.app
        .inject({ method: 'GET', url: '/v1/auth/me', headers })
        .then((r) => r.json<{ support_access: { expires_at: string } | null }>())
    expect((await me()).support_access).toBeNull()
    const granted = (await grantSupport(t.app, shop, 3)).json<Access>()
    expect((await me()).support_access).toEqual({ expires_at: granted.grant?.expires_at })
  })
})

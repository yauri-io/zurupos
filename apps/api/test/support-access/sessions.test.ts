// SPEC §20.3–§20.5: entering a shop through a handoff, the support session and
// user, what support can and can't do, and how its work shows to the owner.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  APP_HEADERS,
  BROWSER,
  createUser,
  expectStatus,
  headersFor,
  pairDevice,
  pinLogin,
  signupShop,
  staffLogin,
  type Creds,
  type Shop,
  type TestApp,
  createTestApp,
} from '../support/app.js'
import { ownerPool } from '../support/billing.js'
import * as menu from '../support/menu.js'
import { appPool, inTx, operatorPool, sqlStateOf } from '../support/pg.js'
import {
  enterSupportRaw,
  grantSupport,
  makeHandoff,
  makeSupportOperator,
  openSupport,
  type SupportOperator,
} from '../support/support-access.js'

let t: TestApp
const app = appPool(1)
const owner = ownerPool(1)
const ops = operatorPool(1)
let operator: SupportOperator

beforeAll(async () => {
  t = await createTestApp()
  operator = await makeSupportOperator(owner, 'Rina Ops')
})
afterAll(async () => {
  await t.close()
  await Promise.all([app.end(), owner.end(), ops.end()])
})

const get = (creds: Creds, url: string) => t.app.inject({ method: 'GET', url, headers: headersFor(creds) })

type Me = {
  user: { name: string; role: string }
  session: { kind: string; support: { operator_name: string; expires_at: string } | null }
  permissions: string[]
}

const supportUser = (shop: Shop) =>
  inTx(app, shop.tenantId, async (c) => {
    const { rows } = await c.query<{
      id: string
      name: string
      email: string | null
      password_hash: string | null
      pin_hash: string | null
    }>(`select id, name, email, password_hash, pin_hash from users where role = 'support'`)
    return rows
  })

describe('the handoff', () => {
  it('works once, within 60 seconds, only while a grant is on; every refusal is the same', async () => {
    const shop = await signupShop(t.app, 'h')
    const refusal = {
      error: { code: 'VALIDATION', details: { field: 'token', problem: 'invalid_or_expired' } },
    }

    // No grant: refused (and spent).
    const noGrant = await makeHandoff(ops, shop.tenantId, operator)
    expect((await enterSupportRaw(t.app, noGrant)).json()).toMatchObject(refusal)

    await grantSupport(t.app, shop, 1)
    const token = await makeHandoff(ops, shop.tenantId, operator)
    const first = expectStatus(await enterSupportRaw(t.app, token), 204)
    expect(first.cookies.find((c) => c.name === 'zuru_session')?.httpOnly).toBe(true)
    const second = await enterSupportRaw(t.app, token)
    expect(second.statusCode).toBe(400)
    expect(second.json()).toMatchObject(refusal)

    // 61 seconds old: expired.
    const late = await makeHandoff(ops, shop.tenantId, operator, -1)
    expect((await enterSupportRaw(t.app, late)).json()).toMatchObject(refusal)
    // Unknown and malformed.
    expect((await enterSupportRaw(t.app, 'A'.repeat(43))).json()).toMatchObject(refusal)
    expect((await enterSupportRaw(t.app, 'nope')).json()).toMatchObject(refusal)
  })

  it('the same token posted five times at once opens one session', async () => {
    const shop = await signupShop(t.app, 'h-race')
    await grantSupport(t.app, shop, 1)
    const token = await makeHandoff(ops, shop.tenantId, operator)
    const results = await Promise.all(Array.from({ length: 5 }, () => enterSupportRaw(t.app, token)))
    expect(results.map((r) => r.statusCode).sort()).toEqual([204, 400, 400, 400, 400])
  })

  it('needs the CSRF header and the dashboard origin', async () => {
    const shop = await signupShop(t.app, 'h-csrf')
    await grantSupport(t.app, shop, 1)
    const token = await makeHandoff(ops, shop.tenantId, operator)
    const bare = await t.app.inject({ method: 'POST', url: '/v1/auth/support', payload: { token } })
    expect(bare.statusCode).toBe(403)
    const foreign = await t.app.inject({
      method: 'POST',
      url: '/v1/auth/support',
      headers: { ...BROWSER, origin: 'https://evil.example' },
      payload: { token },
    })
    expect(foreign.statusCode).toBe(403)
    // Still unspent.
    expectStatus(await enterSupportRaw(t.app, token), 204)
  })

  it('an ended shop can’t be entered, even with a grant from before', async () => {
    const shop = await signupShop(t.app, 'h-ended')
    await grantSupport(t.app, shop, 1)
    await inTx(owner, shop.tenantId, (c) => c.query(`update subscriptions set ended_at = now()`))
    const token = await makeHandoff(ops, shop.tenantId, operator)
    expect((await enterSupportRaw(t.app, token)).statusCode).toBe(400)
  })
})

describe('the support session', () => {
  it('is the shop’s one support user, at most 2 hours and never past the grant', async () => {
    const shop = await signupShop(t.app, 's')
    const support = await openSupport(t.app, ops, shop, operator)
    const me = expectStatus(await get(support, '/v1/auth/me'), 200).json<Me>()
    expect(me.user).toMatchObject({ name: 'Zuru Support', role: 'support' })
    expect(me.session.kind).toBe('support')
    expect(me.session.support?.operator_name).toBe('Rina Ops')
    const hours = (new Date(me.session.support?.expires_at ?? '').getTime() - Date.now()) / 3_600_000
    expect(hours).toBeGreaterThan(1.99)
    // The database's clock and this process's may differ by a few milliseconds.
    expect(hours).toBeLessThan(2.01)
    expect([...me.permissions].sort()).toEqual(
      [
        'dashboard.access',
        'menu.availability',
        'menu.manage',
        'online_menu.items',
        'settings.view',
        'stock.adjust',
        'stock.view',
      ].sort(),
    )

    // A second entry reuses the same user.
    await openSupport(t.app, ops, shop, operator, { grant: false })
    const users = await supportUser(shop)
    expect(users).toHaveLength(1)
    expect(users[0]).toMatchObject({ name: 'Zuru Support', email: null, password_hash: null, pin_hash: null })

    // A grant ending in 30 minutes caps the session there.
    const soon = await signupShop(t.app, 's-soon')
    await grantSupport(t.app, soon, 1)
    await inTx(owner, soon.tenantId, (c) =>
      c.query(`update support_grants set expires_at = now() + interval '30 minutes'`),
    )
    const capped = await openSupport(t.app, ops, soon, operator, { grant: false })
    const cappedMe = expectStatus(await get(capped, '/v1/auth/me'), 200).json<Me>()
    const minutes = (new Date(cappedMe.session.support?.expires_at ?? '').getTime() - Date.now()) / 60_000
    expect(minutes).toBeGreaterThan(29)
    expect(minutes).toBeLessThan(30.1)
  })

  it('ends on its next request once the grant expires mid-session', async () => {
    const shop = await signupShop(t.app, 's-exp')
    const support = await openSupport(t.app, ops, shop, operator)
    expect((await get(support, '/v1/items')).statusCode).toBe(200)
    await inTx(owner, shop.tenantId, (c) =>
      c.query(
        `update support_grants set starts_at = now() - interval '1 day', expires_at = now() - interval '1 second'`,
      ),
    )
    expect((await get(support, '/v1/items')).statusCode).toBe(401)
  })

  it('ends when its own 2 hours are up, and logout ends it', async () => {
    const shop = await signupShop(t.app, 's-2h')
    const support = await openSupport(t.app, ops, shop, operator)
    await inTx(owner, shop.tenantId, (c) =>
      c.query(`update sessions set expires_at = now() - interval '1 second' where kind = 'support'`),
    )
    expect((await get(support, '/v1/items')).statusCode).toBe(401)

    const again = await openSupport(t.app, ops, shop, operator, { grant: false })
    expectStatus(
      await t.app.inject({ method: 'POST', url: '/v1/auth/logout', headers: headersFor(again) }),
      204,
    )
    expect((await get(again, '/v1/items')).statusCode).toBe(401)
  })
})

describe('the support user is never staff', () => {
  it('not in users, the staff picker or the roster; not editable; no PIN, pairing or password login', async () => {
    const shop = await signupShop(t.app, 'u')
    await openSupport(t.app, ops, shop, operator)
    const [support] = await supportUser(shop)
    const supportId = support?.id ?? ''
    const ownerCreds: Creds = { kind: 'dashboard', cookie: shop.ownerCookie }

    const users = expectStatus(await get(ownerCreds, '/v1/users'), 200)
    expect(users.body).not.toContain(supportId)
    expect(users.body).not.toContain('Zuru Support')
    for (const [method, url, payload] of [
      ['PATCH', `/v1/users/${supportId}`, { name: 'Bukan support' }],
      ['POST', `/v1/users/${supportId}/deactivate`, undefined],
      ['POST', `/v1/users/${supportId}/reset-pin`, { pin: '8642' }],
    ] as const) {
      const res = await menu.api(t.app, ownerCreds, method, url, payload)
      expect(res.statusCode, url).toBe(404)
    }

    const paired = await pairDevice(t.app, shop.owner.email, shop.owner.password)
    const device: Creds = { kind: 'device', deviceToken: paired.device_token }
    const picker = expectStatus(await get(device, '/v1/device/staff'), 200)
    expect(picker.body).not.toContain(supportId)
    expect((await pinLogin(t.app, paired.device_token, supportId, '0000')).statusCode).toBe(404)

    // A cashier can't name it as a void approver.
    const cashier = await createUser(t.app, shop.ownerCookie, { name: 'Kasir', role: 'cashier', pin: '4826' })
    const staffToken = await staffLogin(t.app, paired.device_token, cashier.id, cashier.pin)
    const cat = await menu.createCategory(t.app, ownerCreds, 'Kopi')
    const item = await menu.createItem(t.app, ownerCreds, cat.id)
    const order = expectStatus(
      await t.app.inject({
        method: 'POST',
        url: '/v1/orders',
        headers: {
          ...APP_HEADERS,
          ...headersFor({ kind: 'staff', deviceToken: paired.device_token, staffToken }),
        },
        payload: {
          client_order_id: crypto.randomUUID(),
          order_type: 'takeaway',
          lines: [{ item_id: item.id, qty: 1 }],
          payments: [{ method: 'qris', amount: 25000 }],
        },
      }),
      201,
    ).json<{ id: string }>()
    const voided = await t.app.inject({
      method: 'POST',
      url: `/v1/orders/${order.id}/void`,
      headers: {
        ...APP_HEADERS,
        ...headersFor({ kind: 'staff', deviceToken: paired.device_token, staffToken }),
      },
      payload: { reason: 'salah', restock: false, approval: { user_id: supportId, pin: '0000' } },
    })
    expect(voided.statusCode).toBe(403)

    // Email, password and PIN are impossible for the role (so are login and pairing).
    for (const set of [`email = 'zs@example.com'`, `password_hash = 'x'`, `pin_hash = 'x'`]) {
      const state = await inTx(app, shop.tenantId, (c) =>
        sqlStateOf(c, () => c.query(`update users set ${set} where id = $1`, [supportId])),
      )
      expect(state, set).toBe('23514')
    }
  })
})

describe('what support can do (setup) and can’t (everything else)', () => {
  it('creates items, ingredients and recipes; gets the manager-shaped responses', async () => {
    const shop = await signupShop(t.app, 'p')
    const support = await openSupport(t.app, ops, shop, operator)
    const cat = await menu.createCategory(t.app, support, 'Kopi')
    const item = await menu.createItem(t.app, support, cat.id, 'Es Kopi Susu', 22000)
    const milk = await menu.createIngredient(t.app, support, 'Susu')
    await menu.putRecipe(t.app, support, item.id, [{ ingredient_id: milk.id, qty: '150' }])
    const group = await menu.createGroup(t.app, support, 'Ukuran')
    await menu.createOption(t.app, support, group.id, 'Large')
    expectStatus(
      await menu.api(t.app, support, 'POST', '/v1/stock/in', {
        ingredient_id: milk.id,
        qty: '1000',
        total_cost: 20000,
      }),
      200,
    )
    const ingredient = expectStatus(await get(support, `/v1/ingredients/${milk.id}`), 200).json<
      Record<string, unknown>
    >()
    expect(ingredient).not.toHaveProperty('avg_cost')
    const movements = expectStatus(await get(support, `/v1/ingredients/${milk.id}/movements`), 200)
    expect(movements.body).not.toContain('unit_cost')
    expect(movements.body).not.toContain('total_cost')
    expectStatus(
      await menu.api(t.app, support, 'PATCH', `/v1/items/${item.id}/availability`, { is_available: false }),
      200,
    )
  })

  it('403 on reports, costs, orders, users, devices, settings changes, billing, support access and the audit log', async () => {
    const shop = await signupShop(t.app, 'p-no')
    const support = await openSupport(t.app, ops, shop, operator)
    const today = new Date().toISOString().slice(0, 10)
    for (const [method, url, payload] of [
      ['GET', `/v1/reports/summary?from=${today}&to=${today}`, undefined],
      ['GET', `/v1/reports/margin?from=${today}&to=${today}`, undefined],
      ['GET', '/v1/reports/stock-value', undefined],
      ['GET', `/v1/orders?from=${today}&to=${today}`, undefined],
      ['GET', '/v1/orders/today', undefined],
      ['POST', '/v1/orders', {}],
      ['GET', '/v1/users', undefined],
      ['POST', '/v1/users', { name: 'X', role: 'cashier', pin: '4826' }],
      ['GET', '/v1/devices', undefined],
      ['PATCH', '/v1/settings', { name: 'Diganti' }],
      ['GET', '/v1/billing', undefined],
      ['POST', '/v1/billing/claims', {}],
      ['GET', '/v1/support-access', undefined],
      ['POST', '/v1/support-access/grant', { days: 30 }],
      ['POST', '/v1/support-access/extend', { days: 30 }],
      ['POST', '/v1/support-access/revoke', undefined],
      ['GET', '/v1/audit', undefined],
      ['GET', '/v1/admin/stock-invariant', undefined],
      ['PATCH', '/v1/online-menu', { tagline: 'x' }],
      ['POST', '/v1/online-menu/publish', undefined],
    ] as const) {
      const res = await menu.api(t.app, support, method, url, payload)
      expect(res.statusCode, `${method} ${url}`).toBe(403)
    }
    // Reading settings is allowed (settings.view), like every staff role.
    expect((await get(support, '/v1/settings')).statusCode).toBe(200)
  })
})

describe('the owner sees support’s work', () => {
  it('every entry from a support session names the operator; GET /v1/audit shows it', async () => {
    const shop = await signupShop(t.app, 'a')
    const support = await openSupport(t.app, ops, shop, operator)
    const cat = await menu.createCategory(t.app, support, 'Kopi')
    const item = await menu.createItem(t.app, support, cat.id, 'Kopi Susu', 20000)
    expectStatus(await menu.api(t.app, support, 'PATCH', `/v1/items/${item.id}`, { price: 23000 }), 200)
    const milk = await menu.createIngredient(t.app, support, 'Susu')
    await menu.putRecipe(t.app, support, item.id, [{ ingredient_id: milk.id, qty: '150' }])
    // The owner's own change is not marked.
    const ownerCreds: Creds = { kind: 'dashboard', cookie: shop.ownerCookie }
    expectStatus(await menu.api(t.app, ownerCreds, 'PATCH', `/v1/items/${item.id}`, { price: 24000 }), 200)

    type Entry = {
      action: string
      actor: { name: string; role: string }
      support_operator: string | null
      data: Record<string, unknown>
    }
    const entries = expectStatus(await get(ownerCreds, '/v1/audit'), 200).json<{ entries: Entry[] }>().entries
    const bySupport = entries.filter((e) => e.support_operator !== null)
    expect(bySupport.map((e) => e.action).sort()).toEqual(
      ['menu.price_change', 'recipe.change', 'support.session_start'].sort(),
    )
    for (const e of bySupport) {
      expect(e.actor).toMatchObject({ name: 'Zuru Support', role: 'support' })
      expect(e.support_operator).toBe('Rina Ops')
      expect(e.data).not.toHaveProperty('support')
    }
    const ownerPrice = entries.find((e) => e.action === 'menu.price_change' && e.support_operator === null)
    expect(ownerPrice?.actor.role).toBe('owner')

    // Stored with operator id and name, as SPEC §20.3 says.
    const stored = await inTx(app, shop.tenantId, async (c) => {
      const { rows } = await c.query<{ data: { support?: unknown } }>(
        `select data from audit_log where action = 'recipe.change'`,
      )
      return rows[0]?.data.support
    })
    expect(stored).toEqual({ operator_id: operator.id, operator_name: 'Rina Ops' })
  })

  it('the settings card lists the last 10 support sessions', async () => {
    const shop = await signupShop(t.app, 'a-list')
    await grantSupport(t.app, shop, 1)
    for (let i = 0; i < 11; i += 1) await openSupport(t.app, ops, shop, operator, { grant: false })
    const res = expectStatus(
      await t.app.inject({
        method: 'GET',
        url: '/v1/support-access',
        headers: headersFor({ kind: 'dashboard', cookie: shop.ownerCookie }),
      }),
      200,
    ).json<{ sessions: { operator_name: string }[] }>()
    expect(res.sessions).toHaveLength(10)
    expect(res.sessions[0]?.operator_name).toBe('Rina Ops')
  })
})

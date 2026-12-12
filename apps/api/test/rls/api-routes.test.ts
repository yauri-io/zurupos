// SPEC §3.6 #6 — every route in the OpenAPI document, called with shop A's
// credentials and shop B's resource ids, answers 404 and never returns B's data.
// The registries below must classify every operation; an unclassified route
// fails the meta-test, so new routes are covered automatically (D-022).
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  createUser,
  expectStatus,
  headersFor,
  pairDevice,
  APP_HEADERS,
  type Creds,
  type TestApp,
} from '../support/app.js'
import { createTestApp } from '../support/app.js'
import * as menu from '../support/menu.js'
import { ownerPool } from '../support/billing.js'
import { appPool, inTx, operatorPool } from '../support/pg.js'
import { makeSupportOperator, openSupport } from '../support/support-access.js'
import { buildFullShop, leakedSecrets, type FullShop } from '../support/shops.js'
import { multipart, solidImage } from '../support/images.js'
import { readWorkbook } from '../../src/xlsx/read.js'

type Caller = 'dashboard' | 'staff' | 'device'
type Resource =
  | 'user'
  | 'device'
  | 'category'
  | 'item'
  | 'modifier_group'
  | 'modifier_option'
  | 'ingredient'
  | 'discount'
  | 'order'
  | 'gallery'

// Routes with path params. Each param names the kind of resource it addresses.
// `upload` routes get a real image as multipart, so they reach the id check.
const ID_ROUTES: Record<
  string,
  { caller: Caller; params: Record<string, Resource>; body?: unknown; upload?: true }
> = {
  'POST /v1/devices/{id}/revoke': { caller: 'dashboard', params: { id: 'device' } },
  'PATCH /v1/users/{id}': { caller: 'dashboard', params: { id: 'user' }, body: { name: 'Hijacked' } },
  'POST /v1/users/{id}/reset-pin': { caller: 'dashboard', params: { id: 'user' }, body: { pin: '8642' } },
  'POST /v1/users/{id}/deactivate': { caller: 'dashboard', params: { id: 'user' } },
  'PATCH /v1/categories/{id}': {
    caller: 'dashboard',
    params: { id: 'category' },
    body: { name: 'Hijacked' },
  },
  'DELETE /v1/categories/{id}': { caller: 'dashboard', params: { id: 'category' } },
  'GET /v1/items/{id}': { caller: 'dashboard', params: { id: 'item' } },
  'PATCH /v1/items/{id}': { caller: 'dashboard', params: { id: 'item' }, body: { price: 1 } },
  'PATCH /v1/items/{id}/availability': {
    caller: 'staff',
    params: { id: 'item' },
    body: { is_available: false },
  },
  'PUT /v1/items/{id}/modifier-groups': {
    caller: 'dashboard',
    params: { id: 'item' },
    body: { group_ids: [] },
  },
  'DELETE /v1/items/{id}': { caller: 'dashboard', params: { id: 'item' } },
  'GET /v1/items/{id}/recipe': { caller: 'dashboard', params: { id: 'item' } },
  'PUT /v1/items/{id}/recipe': { caller: 'dashboard', params: { id: 'item' }, body: { lines: [] } },
  'PATCH /v1/modifier-groups/{id}': {
    caller: 'dashboard',
    params: { id: 'modifier_group' },
    body: { name: 'X' },
  },
  'DELETE /v1/modifier-groups/{id}': { caller: 'dashboard', params: { id: 'modifier_group' } },
  'PUT /v1/modifier-groups/{id}/items': {
    caller: 'dashboard',
    params: { id: 'modifier_group' },
    body: { item_ids: [] },
  },
  'PATCH /v1/modifier-options/{id}': {
    caller: 'dashboard',
    params: { id: 'modifier_option' },
    body: { name: 'X' },
  },
  'DELETE /v1/modifier-options/{id}': { caller: 'dashboard', params: { id: 'modifier_option' } },
  'GET /v1/modifier-options/{id}/effects': { caller: 'dashboard', params: { id: 'modifier_option' } },
  'PUT /v1/modifier-options/{id}/effects': {
    caller: 'dashboard',
    params: { id: 'modifier_option' },
    body: { effects: [] },
  },
  'GET /v1/ingredients/{id}': { caller: 'staff', params: { id: 'ingredient' } },
  'PATCH /v1/ingredients/{id}': {
    caller: 'dashboard',
    params: { id: 'ingredient' },
    body: { low_stock_threshold: '1' },
  },
  'DELETE /v1/ingredients/{id}': { caller: 'dashboard', params: { id: 'ingredient' } },
  'GET /v1/ingredients/{id}/movements': { caller: 'staff', params: { id: 'ingredient' } },
  'PATCH /v1/discounts/{id}': { caller: 'dashboard', params: { id: 'discount' }, body: { value: 1 } },
  'DELETE /v1/discounts/{id}': { caller: 'dashboard', params: { id: 'discount' } },
  'GET /v1/orders/{id}': { caller: 'dashboard', params: { id: 'order' } },
  'POST /v1/orders/{id}/void': {
    caller: 'dashboard',
    params: { id: 'order' },
    body: { reason: 'Hijack', restock: false },
  },
  // Online menu (O1, SPEC §12.7).
  'PUT /v1/items/{id}/photo': { caller: 'dashboard', params: { id: 'item' }, upload: true },
  'DELETE /v1/items/{id}/photo': { caller: 'dashboard', params: { id: 'item' } },
  'DELETE /v1/online-menu/gallery/{id}': { caller: 'dashboard', params: { id: 'gallery' } },
}

// Routes that take resource ids in the body.
const BODY_ID_ROUTES: Record<string, { caller: Caller; body: (b: FullShop) => unknown }> = {
  'POST /v1/device/sessions': { caller: 'device', body: (b) => ({ user_id: b.owner.id, pin: b.owner.pin }) },
  'POST /v1/items': {
    caller: 'dashboard',
    body: (b) => ({ category_id: b.seeded.categories, name: 'Hijack', price: 1 }),
  },
  'POST /v1/modifier-options': {
    caller: 'dashboard',
    body: (b) => ({ group_id: b.seeded.modifier_groups, name: 'Hijack' }),
  },
  'POST /v1/stock/in': {
    caller: 'staff',
    body: (b) => ({ ingredient_id: b.seeded.ingredients, qty: '1', total_cost: 1 }),
  },
  'POST /v1/stock/waste': {
    caller: 'staff',
    body: (b) => ({ ingredient_id: b.seeded.ingredients, qty: '1', reason: 'spilled' }),
  },
  'POST /v1/stock/count': {
    caller: 'staff',
    body: (b) => ({ counts: [{ ingredient_id: b.seeded.ingredients, counted_qty: '0' }] }),
  },
  'POST /v1/orders': {
    caller: 'staff',
    body: (b) => ({
      client_order_id: randomUUID(),
      order_type: 'takeaway',
      lines: [{ item_id: b.seeded.items, qty: 1 }],
      payments: [{ method: 'qris', amount: 25000 }],
    }),
  },
  'POST /v1/recipes/preview': {
    caller: 'dashboard',
    body: (b) => ({ item_id: b.seeded.items, option_ids: [] }),
  },
}

// Reads without ids: the response must contain nothing of B.
const SCAN_ROUTES: Record<string, Caller[]> = {
  'GET /v1/auth/me': ['dashboard', 'staff'],
  'GET /v1/devices': ['dashboard', 'staff'],
  'GET /v1/users': ['dashboard', 'staff'],
  'GET /v1/device/staff': ['device'],
  'GET /v1/settings': ['dashboard', 'staff'],
  'GET /v1/categories': ['dashboard', 'staff'],
  'GET /v1/items': ['dashboard', 'staff'],
  'GET /v1/modifier-groups': ['dashboard', 'staff'],
  'GET /v1/ingredients': ['dashboard', 'staff'],
  'GET /v1/discounts': ['dashboard', 'staff'],
  'GET /v1/orders/today': ['dashboard', 'staff'],
  'GET /v1/admin/stock-invariant': ['dashboard', 'staff'],
  'GET /v1/device/bootstrap': ['dashboard', 'staff'],
  // Reports with names or ids in them (owner only; queried for today's business date).
  'GET /v1/reports/items': ['dashboard'],
  'GET /v1/reports/categories': ['dashboard'],
  'GET /v1/reports/margin': ['dashboard'],
  'GET /v1/reports/stock-value': ['dashboard'],
  'GET /v1/reports/menu-matrix': ['dashboard'],
  'GET /v1/orders': ['dashboard'],
  'GET /v1/online-menu': ['dashboard', 'staff'],
  'GET /v1/online-menu/preview': ['dashboard', 'staff'],
  // Billing (SPEC §19.7): B's seeded events and claims carry B's marker.
  'GET /v1/billing': ['dashboard', 'staff'],
  // Support access (SPEC §20.5): grants name the owner who gave them, and
  // sessions the operator (B's carries B's marker).
  'GET /v1/support-access': ['dashboard', 'staff'],
  // The owner's change history: actor names carry the shop's marker.
  'GET /v1/audit': ['dashboard', 'staff'],
  // Menu export (SPEC §20.6): an .xlsx, scanned cell by cell (bodyText).
  'GET /v1/menu-import/export': ['dashboard', 'staff'],
}

// Reports that are only numbers: nothing to scan for, so each must equal A's own
// figures computed with an explicit `tenant_id = A` (B's seeded order would add to them).
const NUMERIC_REPORTS: Record<string, (r: Json, own: OwnFigures) => unknown[]> = {
  'GET /v1/reports/summary': (r, own) => [r['orders'], own.orders, r['total_collected'], own.total],
  'GET /v1/reports/daily': (r, own) => {
    const day = (r['days'] as Json[])[0] ?? {}
    return [day['orders'], own.orders, day['total_collected'], own.total]
  },
  'GET /v1/reports/hourly': (r, own) => {
    const hours = r['hours'] as Json[]
    return [hours.reduce((n, h) => n + (h['orders'] as number), 0), own.orders]
  },
  'GET /v1/reports/heatmap': (r, own) => {
    const cells = (r['weekdays'] as Json[]).flatMap((w) => w['cells'] as (Json | null)[])
    return [cells.reduce((n, c) => n + ((c?.['orders'] as number | undefined) ?? 0), 0), own.orders]
  },
  'GET /v1/reports/payments': (r, own) => [r['total'], own.payments],
  'GET /v1/reports/voids': (r, own) => [r['count'], own.voids],
  // Online menu views (O3): A's count today, not A's plus B's.
  'GET /v1/online-menu/views': (r, own) => [r['today'], own.views],
}

type Json = Record<string, unknown>

// A spreadsheet's cells as text, so the scan sees names and not deflated bytes.
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const bodyText = (res: { headers: Record<string, unknown>; body: string; rawPayload: Buffer }) =>
  res.headers['content-type'] === XLSX
    ? readWorkbook(res.rawPayload)
        .flatMap((sh) => sh.rows.flatMap((r) => r.cells.map((c) => c?.text ?? '')))
        .join('\n')
    : res.body
type OwnFigures = { orders: number; total: number; payments: number; voids: number; views: number }

// Reports take a date range; the scans use today's business date (seeded orders live there).
const RANGED = (key: string) =>
  (key.startsWith('GET /v1/reports/') && key !== 'GET /v1/reports/stock-value') || key === 'GET /v1/orders'
let today = ''
const withRange = (key: string, path: string) => (RANGED(key) ? `${path}?from=${today}&to=${today}` : path)

// Public routes (§3.6 #9): they take a slug, not credentials, and are meant to
// show a shop's published data, so this sweep skips them; test/public-menu covers them.
const PUBLIC_ROUTES: Record<string, string> = {
  'GET /v1/public/menus/{slug}': 'published online menu by slug (D-081)',
  'POST /v1/public/menus/{slug}/views': 'view beacon by slug; writes only a counter (D-083)',
}

// Reads of a fixed file (no tenant data): A and B must get the same bytes.
const FIXED_FILES: Record<string, Caller> = {
  'GET /v1/menu-import/template': 'dashboard',
}

// Routes that take no tenant resource id at all, with the reason.
const NO_TENANT_INPUT: Record<string, string> = {
  'POST /v1/auth/signup': 'creates a new tenant',
  'POST /v1/auth/invite': 'reads a system-table invite by token, before any tenant exists (§20.7)',
  'POST /v1/auth/login': 'pre-tenant; credentials only',
  'POST /v1/auth/logout': 'acts on the caller’s own session',
  'POST /v1/auth/password/forgot': 'pre-tenant; email only',
  'POST /v1/auth/password/reset': 'pre-tenant; single-use token only',
  'POST /v1/auth/invite/accept': 'pre-tenant; single-use token only',
  'POST /v1/devices/pair': 'pre-tenant; credentials only',
  'DELETE /v1/device/sessions/current': 'acts on the caller’s own session',
  'POST /v1/device/heartbeat': 'acts on the caller’s own device',
  'DELETE /v1/device': 'acts on the caller’s own device (D-048)',
  'POST /v1/users': 'creates a new row in the caller’s tenant',
  'PATCH /v1/settings': 'acts on the caller’s own tenant',
  'POST /v1/categories': 'creates a new row in the caller’s tenant',
  'POST /v1/modifier-groups': 'creates a new row in the caller’s tenant',
  'POST /v1/ingredients': 'creates a new row in the caller’s tenant',
  'POST /v1/discounts': 'creates a new row in the caller’s tenant',
  'PATCH /v1/online-menu': 'acts on the caller’s own tenant',
  'PUT /v1/online-menu/hours': 'acts on the caller’s own tenant',
  'POST /v1/online-menu/publish': 'acts on the caller’s own tenant',
  'POST /v1/online-menu/unpublish': 'acts on the caller’s own tenant',
  'PUT /v1/online-menu/logo': 'acts on the caller’s own tenant (upload)',
  'DELETE /v1/online-menu/logo': 'acts on the caller’s own tenant',
  'PUT /v1/online-menu/cover': 'acts on the caller’s own tenant (upload)',
  'DELETE /v1/online-menu/cover': 'acts on the caller’s own tenant',
  'POST /v1/online-menu/gallery': 'creates a new row in the caller’s tenant (upload)',
  'POST /v1/billing/claims': 'creates a new row in the caller’s tenant (SPEC §19.7)',
  'POST /v1/auth/support': 'pre-tenant; single-use handoff token only (SPEC §20.4)',
  'POST /v1/support-access/grant': 'acts on the caller’s own tenant (SPEC §20.2)',
  'POST /v1/support-access/extend': 'acts on the caller’s own tenant (SPEC §20.2)',
  'POST /v1/support-access/revoke': 'acts on the caller’s own tenant (SPEC §20.2)',
  'POST /v1/menu-import/preview': 'acts on the caller’s own tenant by name (upload; SPEC §20.6)',
  'POST /v1/menu-import/apply': 'acts on the caller’s own tenant by name (upload; SPEC §20.6)',
}

let t: TestApp
const pool = appPool(2)
const ops = operatorPool(1)
const owner = ownerPool(1)
let a: FullShop
let b: FullShop
let operations: string[]
// A's support session (SPEC §20.5): the sweep runs once more with it.
let aSupport: Creds

beforeAll(async () => {
  photo = await solidImage(640, 480)
  t = await createTestApp()
  a = await buildFullShop(t.app, pool, 'A')
  b = await buildFullShop(t.app, pool, 'B')
  for (const shop of [a, b]) await giveReadsSomethingToShow(shop)
  // Both shops opened to support; B's operator carries B's marker, so B's
  // support sessions are something a leak scan would see.
  aSupport = await openSupport(t.app, ops, a, await makeSupportOperator(owner, 'Op A'))
  await openSupport(t.app, ops, b, await makeSupportOperator(owner, `${b.marker} op`))
  today = await inTx(pool, null, async (c) => {
    const { rows } = await c.query<{ d: string }>(
      `select ((now() at time zone 'Asia/Jakarta'))::date::text as d`,
    )
    return rows[0]?.d ?? ''
  })
  const spec = t.app.swagger() as { paths: Record<string, Record<string, unknown>> }
  operations = Object.entries(spec.paths).flatMap(([path, ops]) =>
    Object.keys(ops).map((method) => `${method.toUpperCase()} ${path}`),
  )
})
afterAll(async () => {
  await t.close()
  await pool.end()
  await ops.end()
  await owner.end()
})

const credsOf = (shop: FullShop, caller: Caller): Creds => shop[caller]

// The seeded order moves to "today" (GET /orders/today) and an ingredient whose
// stock has no movements shows up in GET /admin/stock-invariant, so the scans
// below have each shop's data to find.
const giveReadsSomethingToShow = (shop: FullShop) =>
  inTx(pool, shop.tenantId, async (c) => {
    // Menu views today: A and B get different counts, so a sum would show.
    await c.query(
      `insert into menu_views_daily (tenant_id, business_date, source, views)
       values ($1, ((now() at time zone 'Asia/Jakarta'))::date, 'qr', $2)
       on conflict (tenant_id, business_date, source) do update set views = excluded.views`,
      [shop.tenantId, shop.label === 'A' ? 3 : 50],
    )
    await c.query(
      `update orders set business_date = ((now() at time zone 'Asia/Jakarta'))::date where id = $1`,
      [shop.seeded.orders],
    )
    await c.query(`insert into ingredients (tenant_id, name, base_unit, stock_qty) values ($1, $2, 'g', 5)`, [
      shop.tenantId,
      `${shop.marker} unbalanced`,
    ])
  })

const required = (id: string | undefined): string => {
  if (!id) throw new Error('seeded id missing')
  return id
}

const idOf = (shop: FullShop, resource: Resource): string => {
  switch (resource) {
    case 'user':
      return shop.cashier.id
    case 'device':
      return shop.deviceId
    case 'category':
      return required(shop.seeded.categories)
    case 'item':
      return required(shop.seeded.items)
    case 'modifier_group':
      return required(shop.seeded.modifier_groups)
    case 'modifier_option':
      return required(shop.seeded.modifier_options)
    case 'ingredient':
      return required(shop.seeded.ingredients)
    case 'discount':
      return required(shop.seeded.discounts)
    case 'order':
      return required(shop.seeded.orders)
    case 'gallery':
      return required(shop.seeded.menu_gallery)
  }
}

let photo: Buffer
const uploadA = async (url: string, method: 'PUT' | 'POST') => {
  const form = multipart(photo)
  return t.app.inject({
    method,
    url,
    headers: { ...APP_HEADERS, ...headersFor(a.dashboard), ...form.headers },
    payload: form.payload,
  })
}

// A throwaway resource in A, so the positive control can't disturb other tests.
const freshA = async (resource: Resource): Promise<string> => {
  const d = a.dashboard
  const unique = randomUUID().slice(0, 8)
  switch (resource) {
    case 'user':
      return (await createUser(t.app, a.ownerCookie, { name: 'Control', role: 'cashier', pin: '4826' })).id
    case 'device':
      return (await pairDevice(t.app, a.owner.email, a.owner.password, 'Control')).device.id
    case 'category':
      return (await menu.createCategory(t.app, d, `Control ${unique}`)).id
    case 'item':
      return (await menu.createItem(t.app, d, (await menu.createCategory(t.app, d, `C ${unique}`)).id)).id
    case 'modifier_group':
      return (await menu.createGroup(t.app, d, `Control ${unique}`)).id
    case 'modifier_option':
      return (await menu.createOption(t.app, d, (await menu.createGroup(t.app, d, `G ${unique}`)).id)).id
    case 'ingredient':
      return (await menu.createIngredient(t.app, d, `Control ${unique}`)).id
    case 'discount':
      return (await menu.createDiscount(t.app, d, `Control ${unique}`)).id
    case 'order': {
      const res = expectStatus(
        await t.app.inject({
          method: 'POST',
          url: '/v1/orders',
          headers: { ...APP_HEADERS, ...headersFor(a.staff) },
          payload: {
            client_order_id: randomUUID(),
            order_type: 'takeaway',
            lines: [{ item_id: required(a.seeded.items), qty: 1 }],
            payments: [{ method: 'qris', amount: 25000 }],
          },
        }),
        201,
      )
      return res.json<{ id: string }>().id
    }
    case 'gallery': {
      const res = expectStatus(await uploadA('/v1/online-menu/gallery', 'POST'), 201)
      const gallery = res.json<{ gallery: { id: string }[] }>().gallery
      return required(gallery[gallery.length - 1]?.id)
    }
  }
}

const call = (key: string, creds: Creds, url: string, body?: unknown, upload = false) => {
  const [method] = key.split(' ')
  const form = upload ? multipart(photo) : null
  const headers = { ...APP_HEADERS, ...headersFor(creds), ...(form?.headers ?? {}) }
  return t.app.inject({
    method: method as 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
    url,
    headers,
    ...(form
      ? { payload: form.payload }
      : body === undefined
        ? {}
        : { payload: body as Record<string, unknown> }),
  })
}

const fill = (path: string, params: Record<string, string>) =>
  path.replace(/\{(\w+)\}/g, (_, name: string) => params[name] ?? `missing-${name}`)

describe('OpenAPI coverage', () => {
  it('finds the routes', () => {
    expect(operations.length).toBeGreaterThan(10)
  })

  it('classifies every operation exactly once', () => {
    const registries = [
      ID_ROUTES,
      BODY_ID_ROUTES,
      SCAN_ROUTES,
      NUMERIC_REPORTS,
      NO_TENANT_INPUT,
      PUBLIC_ROUTES,
      FIXED_FILES,
    ].map((r) => Object.keys(r))
    const unclassified = operations.filter((op) => !registries.some((keys) => keys.includes(op)))
    const duplicated = operations.filter((op) => registries.filter((keys) => keys.includes(op)).length > 1)
    const stale = registries.flat().filter((key) => !operations.includes(key))
    expect({ unclassified, duplicated, stale }).toEqual({ unclassified: [], duplicated: [], stale: [] })
  })

  it('every route with path params is in ID_ROUTES', () => {
    const withParams = operations.filter((op) => op.includes('{') && !(op in PUBLIC_ROUTES))
    expect(withParams.filter((op) => !(op in ID_ROUTES))).toEqual([])
  })

  it('no GET route is in NO_TENANT_INPUT (reads must be scanned)', () => {
    expect(Object.keys(NO_TENANT_INPUT).filter((k) => k.startsWith('GET '))).toEqual([])
  })
})

describe("A's credentials + B's ids → 404", () => {
  it.each(Object.entries(ID_ROUTES))('%s', async (key, route) => {
    const path = key.split(' ')[1] ?? ''
    const bParams = Object.fromEntries(Object.entries(route.params).map(([p, r]) => [p, idOf(b, r)]))
    const res = await call(key, credsOf(a, route.caller), fill(path, bParams), route.body, route.upload)
    expect(res.statusCode, res.body).toBe(404)
    expect(res.json()).toMatchObject({ error: { code: 'NOT_FOUND' } })
    expect(leakedSecrets(res.body, b)).toEqual([])

    // Positive control: the same call on A's own resource is not a 404.
    const aParams: Record<string, string> = {}
    for (const [p, r] of Object.entries(route.params)) aParams[p] = await freshA(r)
    const own = await call(key, credsOf(a, route.caller), fill(path, aParams), route.body, route.upload)
    expect(own.statusCode, own.body).toBeLessThan(400)
  })

  it.each(Object.entries(BODY_ID_ROUTES))('%s (ids in body)', async (key, route) => {
    const path = key.split(' ')[1] ?? ''
    const res = await call(key, credsOf(a, route.caller), path, route.body(b))
    expect(res.statusCode, res.body).toBe(404)
    expect(leakedSecrets(res.body, b)).toEqual([])
  })

  it("B's resources are untouched afterwards", async () => {
    const users = expectStatus(await call('GET /v1/users', b.dashboard, '/v1/users'), 200).json<{
      users: { id: string; name: string; is_active: boolean }[]
    }>().users
    const cashier = users.find((u) => u.id === b.cashier.id)
    expect(cashier).toMatchObject({ is_active: true, name: b.cashier.name })
    const devices = expectStatus(await call('GET /v1/devices', b.dashboard, '/v1/devices'), 200).json<{
      devices: { id: string; revoked_at: string | null }[]
    }>().devices
    expect(devices.find((d) => d.id === b.deviceId)?.revoked_at).toBeNull()
    const menu = expectStatus(await call('GET /v1/online-menu', b.dashboard, '/v1/online-menu'), 200).json<{
      gallery: { id: string }[]
    }>()
    expect(menu.gallery.map((g) => g.id)).toContain(b.seeded.menu_gallery)
  })
})

describe("reads as A never contain B's data", () => {
  const cases = Object.entries(SCAN_ROUTES).flatMap(([key, callers]) => callers.map((c) => [key, c] as const))
  it.each(cases)('%s as %s', async (key, caller) => {
    const path = withRange(key, key.split(' ')[1] ?? '')
    const res = expectStatus(await call(key, credsOf(a, caller), path), 200)
    expect(leakedSecrets(bodyText(res), b)).toEqual([])
    // Sanity: the scan would notice A's own data, so it is not vacuous.
    expect(leakedSecrets(bodyText(res), a).length).toBeGreaterThan(0)
  })
})

describe('fixed files are the same for every shop', () => {
  it.each(Object.entries(FIXED_FILES))('%s', async (key, caller) => {
    const path = key.split(' ')[1] ?? ''
    const fromA = expectStatus(await call(key, credsOf(a, caller), path), 200)
    const fromB = expectStatus(await call(key, credsOf(b, caller), path), 200)
    expect(fromA.rawPayload.equals(fromB.rawPayload)).toBe(true)
    expect(leakedSecrets(bodyText(fromA), b)).toEqual([])
  })
})

describe("A's credentials + B's ids in the query string → 404", () => {
  it('GET /v1/reports/menu-matrix?category_id', async () => {
    const path = (shop: FullShop) =>
      `/v1/reports/menu-matrix?from=${today}&to=${today}&category_id=${idOf(shop, 'category')}`
    const res = await call('GET /v1/reports/menu-matrix', a.dashboard, path(b))
    expect(res.statusCode, res.body).toBe(404)
    expect(res.json()).toMatchObject({ error: { code: 'NOT_FOUND' } })
    expect(leakedSecrets(res.body, b)).toEqual([])
    // Positive control: A's own category answers, without B's data.
    const own = expectStatus(await call('GET /v1/reports/menu-matrix', a.dashboard, path(a)), 200)
    expect(leakedSecrets(own.body, b)).toEqual([])
  })
})

describe("number-only reports as A count only A's orders", () => {
  // Explicit tenant filter, independent of RLS, so a leak can't hide in both sides.
  const ownFigures = () =>
    inTx(pool, a.tenantId, async (c) => {
      const q = async (text: string) =>
        Number((await c.query<{ n: string }>(text, [a.tenantId, today])).rows[0]?.n ?? 0)
      return {
        orders: await q(
          `select count(*) n from orders where tenant_id = $1 and status = 'paid' and business_date = $2`,
        ),
        total: await q(
          `select coalesce(sum(total), 0) n from orders where tenant_id = $1 and status = 'paid' and business_date = $2`,
        ),
        payments: await q(
          `select coalesce(sum(p.amount), 0) n from payments p join orders o on o.id = p.order_id
           where o.tenant_id = $1 and o.status = 'paid' and o.business_date = $2`,
        ),
        voids: await q(
          `select count(*) n from orders where tenant_id = $1 and status = 'voided' and business_date = $2`,
        ),
        views: await q(
          `select coalesce(sum(views), 0) n from menu_views_daily where tenant_id = $1 and business_date = $2`,
        ),
      }
    })

  it.each(Object.keys(NUMERIC_REPORTS))('%s', async (key) => {
    const own = await ownFigures()
    expect(own.orders, 'A has an order today, so the check is not vacuous').toBeGreaterThan(0)
    const res = expectStatus(await call(key, a.dashboard, withRange(key, key.split(' ')[1] ?? '')), 200)
    const [actual, expected, ...more] = NUMERIC_REPORTS[key]?.(res.json<Json>(), own) ?? []
    expect(actual).toBe(expected)
    for (let i = 0; i < more.length; i += 2) expect(more[i]).toBe(more[i + 1])
  })
})

// Routes on A's own resources whose body references other rows: B's ids there
// must be rejected as NOT_FOUND too (D-022: ids in bodies, covered per module).
describe("A's own resource + B's ids in the body → 404", () => {
  const cases: [string, (b: FullShop) => Promise<{ url: string; method: 'PATCH' | 'PUT'; body: unknown }>][] =
    [
      [
        'PATCH /v1/items/{id} with B category_id',
        async (b) => ({
          method: 'PATCH',
          url: `/v1/items/${await freshA('item')}`,
          body: { category_id: b.seeded.categories },
        }),
      ],
      [
        'PUT /v1/items/{id}/modifier-groups with B group',
        async (b) => ({
          method: 'PUT',
          url: `/v1/items/${await freshA('item')}/modifier-groups`,
          body: { group_ids: [b.seeded.modifier_groups] },
        }),
      ],
      [
        'PUT /v1/items/{id}/recipe with B ingredient',
        async (b) => ({
          method: 'PUT',
          url: `/v1/items/${await freshA('item')}/recipe`,
          body: { lines: [{ ingredient_id: b.seeded.ingredients, qty: '1' }] },
        }),
      ],
      [
        'PUT /v1/modifier-options/{id}/effects with B ingredient',
        async (b) => ({
          method: 'PUT',
          url: `/v1/modifier-options/${await freshA('modifier_option')}/effects`,
          body: { effects: [{ effect: 'add', ingredient_id: b.seeded.ingredients, qty: '5' }] },
        }),
      ],
      [
        'PUT /v1/modifier-options/{id}/effects with B replace target',
        async (b) => ({
          method: 'PUT',
          url: `/v1/modifier-options/${await freshA('modifier_option')}/effects`,
          body: {
            effects: [
              {
                effect: 'replace',
                ingredient_id: await freshA('ingredient'),
                target_ingredient_id: b.seeded.ingredients,
              },
            ],
          },
        }),
      ],
    ]

  it.each(cases)('%s', async (_, build) => {
    const { method, url, body } = await build(b)
    const res = await call(`${method} ${url}`, a.dashboard, url, body)
    expect(res.statusCode, res.body).toBe(404)
    expect(leakedSecrets(res.body, b)).toEqual([])
  })

  it('POST /v1/recipes/preview with A item and B option', async () => {
    const res = await call('POST /v1/recipes/preview', a.dashboard, '/v1/recipes/preview', {
      item_id: await freshA('item'),
      option_ids: [b.seeded.modifier_options],
    })
    expect(res.statusCode, res.body).toBe(404)
  })

  it("B's menu rows are untouched afterwards", async () => {
    const item = expectStatus(await call('GET', b.dashboard, `/v1/items/${b.seeded.items}`), 200).json<{
      price: number
      name: string
      is_available: boolean
      modifier_group_ids: string[]
    }>()
    expect(item).toMatchObject({
      price: 25000,
      is_available: true,
      modifier_group_ids: [b.seeded.modifier_groups],
    })
    const recipe = expectStatus(
      await call('GET', b.dashboard, `/v1/items/${b.seeded.items}/recipe`),
      200,
    ).json<{
      lines: unknown[]
    }>()
    expect(recipe.lines).toHaveLength(1)
    const effects = expectStatus(
      await call('GET', b.dashboard, `/v1/modifier-options/${b.seeded.modifier_options}/effects`),
      200,
    ).json<{ effects: unknown[] }>()
    expect(effects.effects).toHaveLength(1)
    const lists = await Promise.all(
      ['categories', 'modifier-groups', 'ingredients', 'discounts'].map(
        async (path) => expectStatus(await call('GET', b.dashboard, `/v1/${path}`), 200).body,
      ),
    )
    for (const [i, id] of [
      b.seeded.categories,
      b.seeded.modifier_groups,
      b.seeded.ingredients,
      b.seeded.discounts,
    ].entries()) {
      expect(lists[i]).toContain(id)
    }
  })
})

// SPEC §20.5: the #6 sweep once more with A's support session. Every route
// answers 404 on B's ids where the role is allowed, and 403 where it isn't,
// whatever the ids. Device-token routes don't take a dashboard session (401).
describe("A's support session + B's ids → 404, or 403 where support isn't allowed", () => {
  const expectRefusal = (status: number, body: string) => {
    expect([403, 404], body).toContain(status)
    expect(leakedSecrets(body, b)).toEqual([])
  }

  it.each(Object.entries(ID_ROUTES))('%s', async (key, route) => {
    const path = key.split(' ')[1] ?? ''
    const bParams = Object.fromEntries(Object.entries(route.params).map(([p, r]) => [p, idOf(b, r)]))
    const res = await call(key, aSupport, fill(path, bParams), route.body, route.upload)
    expectRefusal(res.statusCode, res.body)
    // The same call on A's own resource: 403 stays 403 (the role), 404 becomes a success.
    const aParams: Record<string, string> = {}
    for (const [p, r] of Object.entries(route.params)) aParams[p] = await freshA(r)
    const own = await call(key, aSupport, fill(path, aParams), route.body, route.upload)
    if (res.statusCode === 403) {
      expect(own.statusCode, own.body).toBe(403)
      expect(own.json()).toMatchObject({ error: { code: 'FORBIDDEN' } })
    } else {
      expect(own.statusCode, own.body).toBeLessThan(400)
    }
  })

  it.each(Object.entries(BODY_ID_ROUTES))('%s (ids in body)', async (key, route) => {
    const path = key.split(' ')[1] ?? ''
    const res = await call(key, aSupport, path, route.body(b))
    if (route.caller === 'device') {
      expect(res.statusCode, res.body).toBe(401)
      return
    }
    expectRefusal(res.statusCode, res.body)
  })

  const scans = Object.entries(SCAN_ROUTES).map(([key, callers]) => [key, callers] as const)
  it.each(scans)('%s reads nothing of B (or 403)', async (key, callers) => {
    const res = await call(key, aSupport, withRange(key, key.split(' ')[1] ?? ''))
    if (callers.includes('device') && !callers.includes('dashboard')) {
      expect(res.statusCode, res.body).toBe(401)
      return
    }
    expect([200, 403], res.body).toContain(res.statusCode)
    expect(leakedSecrets(bodyText(res), b)).toEqual([])
  })

  it.each(Object.keys(NUMERIC_REPORTS))('%s → 403 (reports are the owner’s)', async (key) => {
    const res = await call(key, aSupport, withRange(key, key.split(' ')[1] ?? ''))
    expect(res.statusCode, res.body).toBe(403)
  })
})

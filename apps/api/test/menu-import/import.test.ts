// Menu import S2 (SPEC §20.6, §20.8) through the real routes and Postgres:
// Kopi Demo into an empty shop and its §7.1 recipe preview, stock-in costs and
// movements, all-or-nothing on a bad row, an unchanged export re-imported,
// re-upload warning, audit, and who may import.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { demoSheets, type TemplateSheet } from '../../src/domain/menu-import/template.js'
import { readWorkbook } from '../../src/xlsx/read.js'
import { writeWorkbook } from '../../src/xlsx/write.js'
import {
  createTestApp,
  expectStatus,
  headersFor,
  signupShop,
  type Creds,
  type TestApp,
} from '../support/app.js'
import { ownerPool } from '../support/billing.js'
import { multipart } from '../support/images.js'
import { api } from '../support/menu.js'
import { appPool } from '../support/pg.js'
import { auditActions, roleShop, type RoleShop } from '../support/roles.js'
import { makeSupportOperator, openSupport } from '../support/support-access.js'
import { operatorPool } from '../support/pg.js'

let t: TestApp
const pool = appPool(2)
const owner = ownerPool()
const op = operatorPool()

beforeAll(async () => {
  t = await createTestApp()
})
afterAll(async () => {
  await t.close()
  await Promise.all([pool.end(), owner.end(), op.end()])
})

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const fileOf = (sheets: TemplateSheet[]) => Buffer.from(writeWorkbook(sheets))

const upload = (creds: Creds, step: 'preview' | 'apply', file: Buffer, filename = 'menu.xlsx') => {
  const body = multipart(file, { filename, contentType: XLSX })
  return t.app.inject({
    method: 'POST',
    url: `/v1/menu-import/${step}`,
    headers: { ...headersFor(creds), ...body.headers },
    payload: body.payload,
  })
}

type Preview = {
  ok: boolean
  already_applied_at: string | null
  sheets: {
    sheet: string
    rows: number
    errors: number
    entities: { entity: string; create: number; update: number; unchanged: number }[]
  }[]
  errors: { sheet: string; row: number; column: string; code: string }[]
  recipe_changes: { item: string; before: unknown; after: unknown }[]
  stock_in: { ingredient: string; qty: string; total_cost: number }[]
}

const counts = (p: Pick<Preview, 'sheets'>) =>
  Object.fromEntries(
    p.sheets.flatMap((s) => s.entities.map((e) => [e.entity, [e.create, e.update, e.unchanged]])),
  )

const ids = async (creds: Creds) => {
  const ings = expectStatus(await api(t.app, creds, 'GET', '/v1/ingredients'), 200).json<{
    ingredients: { id: string; name: string; stock_qty: string; avg_cost?: string }[]
  }>().ingredients
  const items = expectStatus(await api(t.app, creds, 'GET', '/v1/items'), 200).json<{
    items: { id: string; name: string; price: number; modifier_group_ids: string[] }[]
  }>().items
  const groups = expectStatus(await api(t.app, creds, 'GET', '/v1/modifier-groups'), 200).json<{
    groups: { id: string; name: string; options: { id: string; name: string }[] }[]
  }>().groups
  const ing = (name: string) => ings.find((i) => i.name === name)
  const item = (name: string) => items.find((i) => i.name === name)
  const option = (group: string, name: string) =>
    groups.find((g) => g.name === group)?.options.find((o) => o.name === name)?.id ?? ''
  return { ings, items, groups, ing, item, option }
}

describe('Kopi Demo into an empty shop', () => {
  let shop: RoleShop
  let o: Creds
  const demo = fileOf(demoSheets())

  beforeAll(async () => {
    shop = await roleShop(t.app, 'import-demo')
    o = shop.as.owner
  })

  it('preview counts everything as new and writes nothing', async () => {
    const p = expectStatus(await upload(o, 'preview', demo), 200).json<Preview>()
    expect(p.ok).toBe(true)
    expect(p.errors).toEqual([])
    expect(counts(p)).toEqual({
      ingredients: [8, 0, 0],
      stock_in: [8, 0, 0],
      categories: [2, 0, 0],
      items: [2, 0, 0],
      groups: [4, 0, 0],
      options: [7, 0, 0],
      effects: [4, 0, 0],
      recipes: [2, 0, 0],
    })
    expect(p.stock_in).toContainEqual({ ingredient: 'Biji Kopi', qty: '5000', total_cost: 1250000 })
    expect((await ids(o)).ings).toEqual([])
  })

  it('apply builds the menu; the Large + Oat + Extra shot preview matches SPEC §7.1', async () => {
    const res = expectStatus(await upload(o, 'apply', demo, 'kopi-demo.xlsx'), 200).json<{
      applied: boolean
    }>()
    expect(res.applied).toBe(true)
    const s = await ids(o)
    const kopi = s.item('Kopi Susu Gula Aren')
    expect(kopi?.price).toBe(25000)
    expect(kopi?.modifier_group_ids).toHaveLength(4)
    const preview = expectStatus(
      await api(t.app, o, 'POST', '/v1/recipes/preview', {
        item_id: kopi?.id,
        option_ids: [
          s.option('Ukuran', 'Large'),
          s.option('Susu', 'Oat milk'),
          s.option('Tambahan', 'Extra shot'),
        ],
      }),
      200,
    ).json<{ ingredients: { ingredient_name: string; qty: string }[] }>()
    expect(Object.fromEntries(preview.ingredients.map((i) => [i.ingredient_name, i.qty]))).toEqual({
      'Biji Kopi': '36',
      'Susu Oat': '200',
      'Gula Aren': '20',
      'Cup 16oz': '1',
      Tutup: '1',
    })
  })

  it('stock-in rows give the right stock, average cost and one movement each', async () => {
    const s = await ids(o)
    expect(s.ing('Biji Kopi')).toMatchObject({ stock_qty: '5000', avg_cost: '250' })
    expect(s.ing('Susu Segar')).toMatchObject({ stock_qty: '10000', avg_cost: '22' })
    expect(s.ing('Susu Oat')).toMatchObject({ stock_qty: '6000', avg_cost: '45' })
    const moves = expectStatus(
      await api(t.app, o, 'GET', `/v1/ingredients/${s.ing('Biji Kopi')?.id}/movements`),
      200,
    ).json<{ movements: { type: string; qty_delta: string; total_cost?: number }[] }>().movements
    expect(moves).toEqual([
      expect.objectContaining({ type: 'stock_in', qty_delta: '5000', total_cost: 1250000 }),
    ])
    const invariant = expectStatus(await api(t.app, o, 'GET', '/v1/admin/stock-invariant'), 200).json<{
      mismatches: unknown[]
    }>()
    expect(invariant.mismatches).toEqual([])
  })

  it('the same file again: the preview says it was applied (stock would be added twice)', async () => {
    const p = expectStatus(await upload(o, 'preview', demo), 200).json<Preview>()
    expect(p.already_applied_at).not.toBeNull()
    expect(counts(p).stock_in).toEqual([8, 0, 0])
    expect(counts(p).items).toEqual([0, 0, 2])
  })

  it('the export re-imported is all unchanged, with no stock-in', async () => {
    const res = expectStatus(await api(t.app, o, 'GET', '/v1/menu-import/export'), 200)
    expect(res.headers['content-type']).toBe(XLSX)
    expect(readWorkbook(res.rawPayload).map((s) => s.name)).toEqual([
      'Bahan',
      'Menu',
      'Pilihan',
      'Efek pilihan',
      'Resep',
    ])
    const p = expectStatus(await upload(o, 'preview', res.rawPayload), 200).json<Preview>()
    expect(p.ok).toBe(true)
    expect(counts(p)).toEqual({
      ingredients: [0, 0, 8],
      stock_in: [0, 0, 0],
      categories: [0, 0, 2],
      items: [0, 0, 2],
      groups: [0, 0, 4],
      options: [0, 0, 7],
      effects: [0, 0, 4],
      recipes: [0, 0, 2],
    })
  })

  it('a menu.import audit entry, and the usual recipe and effect entries', async () => {
    const actions = (await auditActions(pool, shop.tenantId)).map((a) => a.action)
    expect(actions.filter((a) => a === 'menu.import')).toHaveLength(1)
    expect(actions.filter((a) => a === 'recipe.change')).toHaveLength(2)
    expect(actions.filter((a) => a === 'option_effects.change')).toHaveLength(4)
    const entry = (await auditActions(pool, shop.tenantId)).find((a) => a.action === 'menu.import')
    expect(entry?.data).toMatchObject({
      file_name: 'kopi-demo.xlsx',
      counts: { items: { create: 2, update: 0 } },
    })
  })
})

describe('all or nothing', () => {
  it('one bad row: preview lists it, apply refuses and writes nothing', async () => {
    const shop = await signupShop(t.app, 'import-bad')
    const o: Creds = { kind: 'dashboard', cookie: shop.ownerCookie }
    const sheets = demoSheets()
    const resep = sheets.find((s) => s.name === 'Resep')
    resep?.rows.push(['Croissant', 'Mentega', { decimal: '10' }])
    const file = fileOf(sheets)
    const p = expectStatus(await upload(o, 'preview', file), 200).json<Preview>()
    expect(p.ok).toBe(false)
    expect(p.errors).toEqual([
      expect.objectContaining({ sheet: 'resep', row: 8, column: 'Bahan', code: 'unknown_ingredient' }),
    ])
    expect(p.sheets.find((s) => s.sheet === 'resep')).toMatchObject({ rows: 7, errors: 1 })
    const res = expectStatus(await upload(o, 'apply', file), 400)
    expect(res.json<{ error: { details: { problem: string } } }>().error.details.problem).toBe(
      'import_has_errors',
    )
    const s = await ids(o)
    expect([s.ings, s.items, s.groups]).toEqual([[], [], []])
  })

  it('a price changed in the file updates it and logs the price change', async () => {
    const shop = await roleShop(t.app, 'import-update')
    const o = shop.as.owner
    expectStatus(await upload(o, 'apply', fileOf(demoSheets())), 200)
    const sheets = demoSheets()
    const menu = sheets.find((s) => s.name === 'Menu')
    const row = menu?.rows[1]
    if (row) row[2] = 'Rp 27.000'
    const p = expectStatus(await upload(o, 'preview', fileOf(sheets)), 200).json<Preview>()
    expect(counts(p).items).toEqual([0, 1, 1])
    // The second apply adds the opening stock again, as the preview warned.
    expectStatus(await upload(o, 'apply', fileOf(sheets)), 200)
    const s = await ids(o)
    expect(s.item('Kopi Susu Gula Aren')?.price).toBe(27000)
    expect(s.ing('Biji Kopi')?.stock_qty).toBe('10000')
    const audit = await auditActions(pool, shop.tenantId)
    expect(audit.filter((a) => a.action === 'menu.price_change')).toHaveLength(1)
  })
})

describe('files and permissions', () => {
  let shop: RoleShop

  beforeAll(async () => {
    shop = await roleShop(t.app, 'import-roles')
  })

  it('template: every sheet plus Petunjuk and Contoh', async () => {
    const res = expectStatus(await api(t.app, shop.as.owner, 'GET', '/v1/menu-import/template'), 200)
    expect(res.headers['content-disposition']).toContain('attachment')
    expect(readWorkbook(res.rawPayload).map((s) => s.name)).toEqual([
      'Petunjuk',
      'Bahan',
      'Menu',
      'Pilihan',
      'Efek pilihan',
      'Resep',
      'Contoh',
    ])
  })

  it('refuses a file that is not .xlsx, and one over 2 MB', async () => {
    const csv = await upload(shop.as.owner, 'preview', Buffer.from('nama,harga\n'), 'menu.csv')
    expect(
      expectStatus(csv, 400).json<{ error: { details: { problem: string } } }>().error.details.problem,
    ).toBe('not_xlsx')
    const renamed = await upload(shop.as.owner, 'preview', Buffer.from('nama,harga\n'), 'menu.xlsx')
    expect(
      expectStatus(renamed, 400).json<{ error: { details: { problem: string } } }>().error.details.problem,
    ).toBe('not_xlsx')
    expectStatus(await upload(shop.as.owner, 'preview', Buffer.alloc(2 * 1024 * 1024 + 1)), 413)
  })

  it('manager and Zuru support can import; cashier and employee get 403', async () => {
    const file = fileOf(demoSheets())
    expectStatus(await upload(shop.as.manager, 'preview', file), 200)
    expectStatus(await upload(shop.as.cashier, 'preview', file), 403)
    expectStatus(await upload(shop.as.employee, 'apply', file), 403)
    expectStatus(await api(t.app, shop.as.cashier, 'GET', '/v1/menu-import/export'), 403)
    const support = await openSupport(t.app, op, shop, await makeSupportOperator(owner, 'Dewi'))
    expectStatus(await upload(support, 'apply', file), 200)
    const entry = (await auditActions(pool, shop.tenantId)).find((a) => a.action === 'menu.import')
    expect(entry?.data).toMatchObject({ support: { operator_name: 'Dewi' } })
  })
})

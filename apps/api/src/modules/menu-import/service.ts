// Menu import (SPEC §20.6): preview, apply, template and export. The plan comes
// from the pure resolver (domain/menu-import); apply runs it through the
// existing menu, recipe and stock services in the request's one tenant
// transaction, so every check they make still holds and any failure leaves
// nothing behind.
import { createHash } from 'node:crypto'
import { writeAudit } from '../../audit/audit.js'
import type { AuthContext } from '../../auth/context.js'
import type { Config } from '../../config/env.js'
import type { Tx } from '../../db/with-tenant.js'
import { analyseWorkbook, type Analysis } from '../../domain/menu-import/analyse.js'
import type { Ref } from '../../domain/menu-import/resolve.js'
import { exportSheets, templateSheets, type TemplateSheet } from '../../domain/menu-import/template.js'
import { apiError } from '../../http/errors.js'
import { iso, money } from '../../http/serialize.js'
import type { MediaStore } from '../../media/store.js'
import { readWorkbook, WorkbookError } from '../../xlsx/read.js'
import { writeWorkbook } from '../../xlsx/write.js'
import * as categories from '../categories/service.js'
import * as ingredients from '../ingredients/service.js'
import * as items from '../items/service.js'
import * as modifiers from '../modifiers/service.js'
import * as recipes from '../recipes/service.js'
import * as stock from '../stock/service.js'
import * as q from './queries.js'

export type ImportDeps = { config: Config; store: MediaStore }
export type ImportFile = { name: string; data: Buffer }

const hashOf = (data: Buffer) => createHash('sha256').update(data).digest('hex')

const readSheets = (data: Buffer) => {
  try {
    return readWorkbook(new Uint8Array(data.buffer, data.byteOffset, data.byteLength))
  } catch (err) {
    if (err instanceof WorkbookError) throw apiError('VALIDATION', { field: 'file', problem: err.reason })
    throw err
  }
}

const analyse = async (trx: Tx, auth: AuthContext, data: Buffer) =>
  analyseWorkbook(readSheets(data), await q.loadSnapshot(trx, auth.tenantId))

const summary = (a: Analysis) => ({
  sheets: a.sheets.map((s) => ({
    sheet: s.sheet,
    rows: s.rows,
    errors: s.errors,
    entities: s.entities.map((e) => ({ ...e })),
  })),
  errors: a.errors.map((e) => ({ ...e, params: e.params ?? {} })),
  warnings: a.warnings.map((w) => ({ ...w, params: w.params ?? {} })),
})

export const preview = async (trx: Tx, auth: AuthContext, file: ImportFile) => {
  const a = await analyse(trx, auth, file.data)
  const hash = hashOf(file.data)
  const appliedAt = await q.lastAppliedAt(trx, auth.tenantId, hash)
  return {
    file_name: file.name,
    hash,
    ok: a.ok,
    already_applied_at: appliedAt ? iso(appliedAt) : null,
    ...summary(a),
    recipe_changes: a.plan.recipes.map((r) => ({
      item: r.itemName,
      before: r.before,
      after: r.lines.map((l) => ({ name: l.name, qty: l.qty })),
    })),
    stock_in: a.plan.stockIns.map((s) => ({
      ingredient: s.name,
      qty: s.qty,
      total_cost: money(s.total_cost),
    })),
  }
}

// Ids of the rows this import creates, by the resolver's keys.
const createdIds = () => {
  const maps = {
    ingredient: new Map<string, string>(),
    category: new Map<string, string>(),
    group: new Map<string, string>(),
    option: new Map<string, string>(),
    item: new Map<string, string>(),
  }
  const id = (kind: keyof typeof maps, ref: Ref): string => {
    if ('id' in ref) return ref.id
    const found = maps[kind].get(ref.key)
    if (!found) throw new Error(`menu import: no ${kind} created for ${ref.key}`)
    return found
  }
  return { maps, id }
}

export const apply = async (trx: Tx, auth: AuthContext, deps: ImportDeps, file: ImportFile) => {
  await q.lockImports(trx, auth.tenantId)
  const a = await analyse(trx, auth, file.data)
  if (!a.ok) throw apiError('VALIDATION', { field: 'file', problem: 'import_has_errors', ...summary(a) })
  const { plan } = a
  const { maps, id } = createdIds()

  for (const c of plan.ingredientCreates) {
    const row = await ingredients.createIngredient(trx, auth, {
      name: c.name,
      base_unit: c.base_unit,
      low_stock_threshold: c.low_stock_threshold,
      purchase_unit_name: c.purchase_unit_name,
      purchase_unit_size: c.purchase_unit_size,
    })
    maps.ingredient.set(c.key, row.id)
  }
  for (const u of plan.ingredientUpdates) await ingredients.updateIngredient(trx, auth, u.id, u.patch)

  for (const c of plan.categoryCreates) {
    const row = await categories.createCategory(trx, auth, { name: c.name, sort: c.sort })
    maps.category.set(c.key, row.id)
  }

  for (const g of plan.groups) {
    let groupId: string
    if (g.create) {
      groupId = (await modifiers.createGroup(trx, auth, { name: g.name, ...g.create })).id
      if ('key' in g.ref) maps.group.set(g.ref.key, groupId)
    } else {
      groupId = id('group', g.ref)
      // Defaults switched off first, so a smaller max never trips on them.
      for (const u of g.updateOptions.filter((o) => o.patch.is_default === false)) {
        await modifiers.updateOption(trx, auth, u.id, { is_default: false })
      }
      if (g.update) await modifiers.updateGroup(trx, auth, groupId, g.update)
    }
    for (const u of g.updateOptions) {
      const { price_delta, ...rest } = u.patch
      const patch = { ...rest, ...(price_delta !== undefined ? { price_delta: money(price_delta) } : {}) }
      if (Object.keys(patch).length > 0) await modifiers.updateOption(trx, auth, u.id, patch)
    }
    for (const o of g.createOptions) {
      const row = await modifiers.createOption(trx, auth, {
        group_id: groupId,
        name: o.name,
        price_delta: money(o.price_delta),
        is_default: o.is_default,
        sort: o.sort,
      })
      maps.option.set(o.key, row.id)
    }
  }

  for (const c of plan.itemCreates) {
    const row = await items.createItem(trx, auth, deps, {
      category_id: id('category', c.category),
      name: c.name,
      price: money(c.price),
      color: c.color,
      sort: c.sort,
    })
    maps.item.set(c.key, row.id)
  }
  for (const u of plan.itemUpdates) {
    const { category, price, ...rest } = u.patch
    await items.updateItem(trx, auth, deps, u.id, {
      ...rest,
      ...(category ? { category_id: id('category', category) } : {}),
      ...(price !== undefined ? { price: money(price) } : {}),
    })
  }
  for (const ig of plan.itemGroups) {
    await items.setModifierGroups(
      trx,
      auth,
      deps,
      id('item', ig.item),
      ig.groups.map((g) => id('group', g)),
    )
  }

  for (const r of plan.recipes) {
    await recipes.putRecipe(
      trx,
      auth,
      id('item', r.item),
      r.lines.map((l) => ({ ingredient_id: id('ingredient', l.ingredient), qty: l.qty })),
    )
  }
  for (const e of plan.effects) {
    await recipes.putEffects(
      trx,
      auth,
      id('option', e.option),
      e.effects.map((x) => ({
        effect: x.effect,
        ingredient_id: id('ingredient', x.ingredient),
        target_ingredient_id: x.target ? id('ingredient', x.target) : null,
        qty: x.qty,
      })),
    )
  }

  // Stock-in through the stock service, one ingredient at a time in ascending
  // id order (CLAUDE.md rule 4).
  const stockIns = plan.stockIns
    .map((s) => ({ ...s, ingredientId: id('ingredient', s.ingredient) }))
    .sort((x, y) => (x.ingredientId < y.ingredientId ? -1 : x.ingredientId > y.ingredientId ? 1 : 0))
  for (const s of stockIns) {
    await stock.stockIn(trx, deps.config, auth, {
      ingredient_id: s.ingredientId,
      qty: s.qty,
      total_cost: money(s.total_cost),
    })
  }

  const hash = hashOf(file.data)
  const counts = Object.fromEntries(
    a.sheets.flatMap((s) => s.entities.map((e) => [e.entity, { create: e.create, update: e.update }])),
  )
  await writeAudit(trx, {
    tenantId: auth.tenantId,
    actorUserId: auth.userId,
    action: 'menu.import',
    entityType: 'menu',
    entityId: null,
    data: { file_name: file.name, hash, counts },
  })
  return { applied: true as const, file_name: file.name, hash, ...summary(a) }
}

const fileOf = (sheets: TemplateSheet[]) => Buffer.from(writeWorkbook(sheets))

export const template = () => fileOf(templateSheets())

export const exportMenu = async (trx: Tx, auth: AuthContext) =>
  fileOf(exportSheets(await q.loadSnapshot(trx, auth.tenantId)))

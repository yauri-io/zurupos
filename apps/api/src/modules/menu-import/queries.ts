// The shop's menu as the import sees it (SPEC §20.6): every category, item,
// modifier group and option, ingredient, recipe line and option effect,
// archived rows included (they're matched, never revived).
import { sql } from 'kysely'
import type { Tx } from '../../db/with-tenant.js'
import { formatQty, parseQty } from '../../domain/decimal.js'
import type {
  BaseUnit,
  EffectKind,
  Selection,
  SnapEffect,
  SnapLine,
  Snapshot,
} from '../../domain/menu-import/types.js'

const qty = (v: string) => formatQty(parseQty(v))

export const loadSnapshot = async (trx: Tx, tenantId: string): Promise<Snapshot> => {
  const [ingredients, categories, items, links, groups, options, lines, effects] = await Promise.all([
    trx
      .selectFrom('ingredients')
      .select([
        'id',
        'name',
        'base_unit',
        'low_stock_threshold',
        'purchase_unit_name',
        'purchase_unit_size',
        'archived_at',
      ])
      .where('tenant_id', '=', tenantId)
      .execute(),
    trx
      .selectFrom('categories')
      .select(['id', 'name', 'sort', 'archived_at'])
      .where('tenant_id', '=', tenantId)
      .execute(),
    trx
      .selectFrom('items')
      .select(['id', 'category_id', 'name', 'price', 'color', 'sort', 'archived_at'])
      .where('tenant_id', '=', tenantId)
      .execute(),
    // Links to live groups only, in the item's order (as the item editor shows them).
    trx
      .selectFrom('item_modifier_groups as l')
      .innerJoin('modifier_groups as g', (j) =>
        j.onRef('g.tenant_id', '=', 'l.tenant_id').onRef('g.id', '=', 'l.group_id'),
      )
      .select(['l.item_id', 'l.group_id'])
      .where('l.tenant_id', '=', tenantId)
      .where('g.archived_at', 'is', null)
      .orderBy('l.item_id')
      .orderBy('l.sort')
      .orderBy('g.sort')
      .execute(),
    trx
      .selectFrom('modifier_groups')
      .select(['id', 'name', 'selection', 'min_select', 'max_select', 'sort', 'archived_at'])
      .where('tenant_id', '=', tenantId)
      .execute(),
    trx
      .selectFrom('modifier_options')
      .select(['id', 'group_id', 'name', 'price_delta', 'is_default', 'sort', 'archived_at'])
      .where('tenant_id', '=', tenantId)
      .execute(),
    trx
      .selectFrom('recipe_lines')
      .select(['item_id', 'ingredient_id', 'qty'])
      .where('tenant_id', '=', tenantId)
      .execute(),
    trx
      .selectFrom('modifier_option_effects')
      .select(['option_id', 'effect', 'ingredient_id', 'target_ingredient_id', 'qty'])
      .where('tenant_id', '=', tenantId)
      .orderBy('option_id')
      .orderBy('sort')
      .execute(),
  ])
  const recipes = new Map<string, SnapLine[]>()
  for (const l of lines) {
    recipes.set(l.item_id, [
      ...(recipes.get(l.item_id) ?? []),
      { ingredient_id: l.ingredient_id, qty: qty(l.qty) },
    ])
  }
  const effectMap = new Map<string, SnapEffect[]>()
  for (const e of effects) {
    effectMap.set(e.option_id, [
      ...(effectMap.get(e.option_id) ?? []),
      {
        effect: e.effect as EffectKind,
        ingredient_id: e.ingredient_id,
        target_ingredient_id: e.target_ingredient_id,
        qty: e.qty === null ? null : qty(e.qty),
      },
    ])
  }
  return {
    ingredients: ingredients.map((i) => ({
      id: i.id,
      name: i.name,
      base_unit: i.base_unit as BaseUnit,
      low_stock_threshold: qty(i.low_stock_threshold),
      purchase_unit_name: i.purchase_unit_name,
      purchase_unit_size: i.purchase_unit_size === null ? null : qty(i.purchase_unit_size),
      archived: i.archived_at !== null,
    })),
    categories: categories.map((c) => ({
      id: c.id,
      name: c.name,
      sort: c.sort,
      archived: c.archived_at !== null,
    })),
    items: items.map((i) => ({
      id: i.id,
      category_id: i.category_id,
      name: i.name,
      price: i.price,
      color: i.color,
      sort: i.sort,
      archived: i.archived_at !== null,
      group_ids: links.filter((l) => l.item_id === i.id).map((l) => l.group_id),
    })),
    groups: groups.map((g) => ({
      id: g.id,
      name: g.name,
      selection: g.selection as Selection,
      min_select: g.min_select,
      max_select: g.max_select,
      sort: g.sort,
      archived: g.archived_at !== null,
      options: options
        .filter((o) => o.group_id === g.id)
        .map((o) => ({
          id: o.id,
          name: o.name,
          price_delta: o.price_delta,
          is_default: o.is_default,
          sort: o.sort,
          archived: o.archived_at !== null,
        })),
    })),
    recipes,
    effects: effectMap,
  }
}

// One import at a time per shop (two at once would both create the same names).
export const lockImports = async (trx: Tx, tenantId: string) => {
  await sql`select pg_advisory_xact_lock(hashtextextended(${`menu_import:${tenantId}`}, 0))`.execute(trx)
}

// When this exact file was last applied to the shop, from the audit log.
export const lastAppliedAt = async (trx: Tx, tenantId: string, hash: string) => {
  const row = await trx
    .selectFrom('audit_log')
    .select('created_at')
    .where('tenant_id', '=', tenantId)
    .where('action', '=', 'menu.import')
    .where(sql<string>`data->>'hash'`, '=', hash)
    .orderBy('created_at', 'desc')
    .limit(1)
    .executeTakeFirst()
  return row?.created_at ?? null
}

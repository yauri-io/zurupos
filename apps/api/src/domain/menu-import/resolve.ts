// The cross-sheet resolver (SPEC §20.6): matches every name in the parsed
// sheets against the shop (and against the other sheets), and turns the file
// into a plan of creates and updates, with counts, errors and warnings. Pure:
// the apply step runs the plan through the existing services.
//
// Rules: names match trimmed and case-insensitive within the shop; an existing
// live row is updated, a new name is created; nothing is archived or deleted;
// archived rows are never revived (a warning when a new one is created beside
// one). A listed item's recipe, a listed option's effects and a listed item's
// group list are replaced; anything not listed keeps what it has. Sort order of
// existing rows is never changed; new rows go after them.
import { nameKey } from './cells.js'
import { MAX_EFFECTS_PER_OPTION } from './efek.js'
import { MAX_GROUPS_PER_ITEM } from './menu.js'
import { MAX_RECIPE_LINES } from './resep.js'
import type {
  BaseUnit,
  EffectKind,
  EfekRow,
  Issue,
  MenuRow,
  ParsedWorkbook,
  PilihanRow,
  ResepRow,
  Selection,
  SheetKey,
  SnapGroup,
  SnapItem,
  Snapshot,
} from './types.js'

// An existing row by id, or one this import creates, by its name key.
export type Ref = { id: string } | { key: string }

export type IngredientCreate = {
  key: string
  name: string
  base_unit: BaseUnit
  low_stock_threshold: string
  purchase_unit_name: string | null
  purchase_unit_size: string | null
}
export type IngredientUpdate = {
  id: string
  patch: {
    name?: string
    low_stock_threshold?: string
    purchase_unit_name?: string | null
    purchase_unit_size?: string | null
  }
}
export type StockIn = { ingredient: Ref; name: string; qty: string; total_cost: bigint }
export type CategoryCreate = { key: string; name: string; sort: number }
export type OptionCreate = {
  key: string
  name: string
  price_delta: bigint
  is_default: boolean
  sort: number
}
export type OptionUpdate = {
  id: string
  patch: { name?: string; price_delta?: bigint; is_default?: boolean }
}
export type GroupPlan = {
  ref: Ref
  name: string
  create: { selection: Selection; min_select: number; max_select: number; sort: number } | null
  update: { name?: string; selection?: Selection; min_select?: number; max_select?: number } | null
  createOptions: OptionCreate[]
  updateOptions: OptionUpdate[]
}
export type ItemCreate = {
  key: string
  name: string
  category: Ref
  price: bigint
  color: string
  sort: number
}
export type ItemUpdate = {
  id: string
  patch: { name?: string; category?: Ref; price?: bigint; color?: string }
}
export type ItemGroups = { item: Ref; groups: Ref[] }
export type RecipeLinePlan = { ingredient: Ref; name: string; qty: string }
export type RecipePlan = {
  item: Ref
  itemName: string
  before: { name: string; qty: string }[] | null
  lines: RecipeLinePlan[]
}
export type EffectPlan = {
  effect: EffectKind
  ingredient: Ref
  target: Ref | null
  qty: string | null
}
export type EffectsPlan = { option: Ref; group: Ref; effects: EffectPlan[] }

export type Plan = {
  ingredientCreates: IngredientCreate[]
  ingredientUpdates: IngredientUpdate[]
  stockIns: StockIn[]
  categoryCreates: CategoryCreate[]
  groups: GroupPlan[]
  itemCreates: ItemCreate[]
  itemUpdates: ItemUpdate[]
  itemGroups: ItemGroups[]
  recipes: RecipePlan[]
  effects: EffectsPlan[]
}

export type Entity =
  'ingredients' | 'stock_in' | 'categories' | 'items' | 'groups' | 'options' | 'recipes' | 'effects'
export type Tally = { entity: Entity; create: number; update: number; unchanged: number }
export type SheetSummary = { sheet: SheetKey; rows: number; errors: number; entities: Tally[] }

export type Resolution = { plan: Plan; sheets: SheetSummary[]; errors: Issue[]; warnings: Issue[] }

const SEP = '\u0000'

const tally = (entity: Entity): Tally => ({ entity, create: 0, update: 0, unchanged: 0 })

type Found<T> = { kind: 'one'; row: T } | { kind: 'none' } | { kind: 'many' }
const findLive = <T extends { name: string; archived: boolean }>(rows: T[], name: string): Found<T> => {
  const k = nameKey(name)
  const hits = rows.filter((r) => !r.archived && nameKey(r.name) === k)
  if (hits.length === 1 && hits[0]) return { kind: 'one', row: hits[0] }
  return hits.length === 0 ? { kind: 'none' } : { kind: 'many' }
}
const hasArchived = (rows: { name: string; archived: boolean }[], name: string) =>
  rows.some((r) => r.archived && nameKey(r.name) === nameKey(name))

const sameRef = (a: Ref, b: Ref) =>
  'id' in a && 'id' in b ? a.id === b.id : 'key' in a && 'key' in b ? a.key === b.key : false

// Every group has at least one row.
const firstOf = <T>(rows: T[]): T => {
  const [first] = rows
  if (first === undefined) throw new Error('menu import: empty group')
  return first
}

const groupBy = <T>(rows: T[], key: (r: T) => string): Map<string, T[]> => {
  const out = new Map<string, T[]>()
  for (const r of rows) out.set(key(r), [...(out.get(key(r)) ?? []), r])
  return out
}

export const resolveImport = (parsed: ParsedWorkbook, snap: Snapshot): Resolution => {
  const errors: Issue[] = []
  const warnings: Issue[] = []
  const err = (sheet: SheetKey, row: number, column: string | null, code: string, params?: Issue['params']) =>
    errors.push({ sheet, row, column, code, ...(params ? { params } : {}) })
  const warn = (sheet: SheetKey, row: number, column: string | null, code: string) =>
    warnings.push({ sheet, row, column, code })

  const plan: Plan = {
    ingredientCreates: [],
    ingredientUpdates: [],
    stockIns: [],
    categoryCreates: [],
    groups: [],
    itemCreates: [],
    itemUpdates: [],
    itemGroups: [],
    recipes: [],
    effects: [],
  }
  const t = {
    ingredients: tally('ingredients'),
    stock_in: tally('stock_in'),
    categories: tally('categories'),
    items: tally('items'),
    groups: tally('groups'),
    options: tally('options'),
    recipes: tally('recipes'),
    effects: tally('effects'),
  }

  // ---- Bahan --------------------------------------------------------------
  // name key → the ingredient this import will use for that name.
  const fileIngredients = new Map<string, { ref: Ref; name: string }>()
  for (const row of parsed.bahan ?? []) {
    const key = nameKey(row.name)
    const live = snap.ingredients.find((i) => !i.archived && nameKey(i.name) === key)
    if (live) {
      if (live.base_unit !== row.unit) {
        err('bahan', row.n, 'Satuan', 'unit_differs', { unit: live.base_unit })
        continue
      }
      const patch: IngredientUpdate['patch'] = {}
      if (live.name !== row.name) patch.name = row.name
      if (row.threshold !== null && row.threshold !== live.low_stock_threshold) {
        patch.low_stock_threshold = row.threshold
      }
      if (
        row.purchaseName !== null &&
        (row.purchaseName !== live.purchase_unit_name || row.purchaseSize !== live.purchase_unit_size)
      ) {
        patch.purchase_unit_name = row.purchaseName
        patch.purchase_unit_size = row.purchaseSize
      }
      if (Object.keys(patch).length > 0) {
        plan.ingredientUpdates.push({ id: live.id, patch })
        t.ingredients.update++
      } else t.ingredients.unchanged++
      fileIngredients.set(key, { ref: { id: live.id }, name: row.name })
    } else {
      if (hasArchived(snap.ingredients, row.name)) warn('bahan', row.n, 'Nama', 'archived_name')
      plan.ingredientCreates.push({
        key,
        name: row.name,
        base_unit: row.unit,
        low_stock_threshold: row.threshold ?? '0',
        purchase_unit_name: row.purchaseName,
        purchase_unit_size: row.purchaseSize,
      })
      t.ingredients.create++
      fileIngredients.set(key, { ref: { key }, name: row.name })
    }
    if (row.stockIn) {
      plan.stockIns.push({
        ingredient: fileIngredients.get(key)?.ref ?? { key },
        name: row.name,
        qty: row.stockIn.qty,
        total_cost: row.stockIn.totalCost,
      })
      t.stock_in.create++
    }
  }

  // An ingredient by name, for recipes and effects. Archived ones only where
  // `used` (the row being replaced already uses them, as the API allows).
  const ingredientRef = (
    sheet: SheetKey,
    n: number,
    column: string,
    name: string,
    used: Set<string>,
  ): { ref: Ref; name: string } | null => {
    const key = nameKey(name)
    const fromFile = fileIngredients.get(key)
    if (fromFile) return fromFile
    const live = snap.ingredients.find((i) => !i.archived && nameKey(i.name) === key)
    if (live) return { ref: { id: live.id }, name: live.name }
    const archived = snap.ingredients.find((i) => i.archived && nameKey(i.name) === key && used.has(i.id))
    if (archived) return { ref: { id: archived.id }, name: archived.name }
    err(
      sheet,
      n,
      column,
      hasArchived(snap.ingredients, name) ? 'ingredient_archived' : 'unknown_ingredient',
      {
        name,
      },
    )
    return null
  }

  // ---- Pilihan ------------------------------------------------------------
  const fileGroups = new Map<string, { ref: Ref; name: string }>()
  const fileOptions = new Map<string, Ref>() // groupKey SEP optionKey
  const liveGroupOf = new Map<string, SnapGroup>() // groupKey → matched existing group
  let nextGroupSort = Math.max(-1, ...snap.groups.map((g) => g.sort)) + 1
  for (const [gkey, rows] of groupBy(parsed.pilihan ?? [], (r: PilihanRow) => nameKey(r.group))) {
    const first = firstOf(rows)
    const found = findLive(snap.groups, first.group)
    if (found.kind === 'many') {
      err('pilihan', first.n, 'Grup', 'ambiguous_name')
      continue
    }
    const existing = found.kind === 'one' ? found.row : null
    if (!existing && hasArchived(snap.groups, first.group)) warn('pilihan', first.n, 'Grup', 'archived_name')
    const fileSel = rows.find((r) => r.selection !== null)?.selection ?? null
    const fileMin = rows.find((r) => r.min !== null)?.min ?? null
    const fileMax = rows.find((r) => r.max !== null)?.max ?? null
    const selection: Selection = fileSel ?? existing?.selection ?? 'single'
    const min = fileMin ?? (existing ? existing.min_select : 0)
    let max: number
    if (fileMax !== null) max = fileMax
    else if (selection === 'single') max = 1
    else if (existing && existing.selection === 'multiple') max = existing.max_select
    else max = Math.max(1, min, rows.length)
    let bad = false
    if (max < 1) {
      err('pilihan', first.n, 'Maks', 'max_at_least_one')
      bad = true
    } else if (min > max) {
      err('pilihan', first.n, 'Min', 'min_greater_than_max')
      bad = true
    } else if (selection === 'single' && max !== 1) {
      err('pilihan', first.n, 'Maks', 'single_select_max_one')
      bad = true
    }
    const groupRef: Ref = existing ? { id: existing.id } : { key: gkey }
    const liveOptions = existing ? existing.options.filter((o) => !o.archived) : []
    let nextOptionSort = Math.max(-1, ...(existing?.options ?? []).map((o) => o.sort)) + 1
    const createOptions: OptionCreate[] = []
    const updateOptions: OptionUpdate[] = []
    const listed = new Set<string>()
    for (const row of rows) {
      const okey = nameKey(row.option)
      const hits = liveOptions.filter((o) => nameKey(o.name) === okey)
      if (hits.length > 1) {
        err('pilihan', row.n, 'Opsi', 'ambiguous_name')
        bad = true
        continue
      }
      const opt = hits[0]
      if (opt) {
        listed.add(opt.id)
        const patch: OptionUpdate['patch'] = {}
        if (opt.name !== row.option) patch.name = row.option
        if (opt.price_delta !== row.priceDelta) patch.price_delta = row.priceDelta
        if (opt.is_default !== row.isDefault) patch.is_default = row.isDefault
        if (Object.keys(patch).length > 0) {
          updateOptions.push({ id: opt.id, patch })
          t.options.update++
        } else t.options.unchanged++
        fileOptions.set(`${gkey}${SEP}${okey}`, { id: opt.id })
      } else {
        if (existing?.options.some((o) => o.archived && nameKey(o.name) === okey)) {
          warn('pilihan', row.n, 'Opsi', 'archived_name')
        }
        const key = `${gkey}${SEP}${okey}`
        createOptions.push({
          key,
          name: row.option,
          price_delta: row.priceDelta,
          is_default: row.isDefault,
          sort: nextOptionSort++,
        })
        t.options.create++
        fileOptions.set(key, { key })
      }
    }
    // Defaults after the import: the file's, plus unlisted options that keep theirs
    // (a single-select group's new default replaces the old one).
    const fileDefaults = rows.filter((r) => r.isDefault).length
    const keptDefaults = liveOptions.filter((o) => o.is_default && !listed.has(o.id)).length
    const defaults = selection === 'single' && fileDefaults === 1 ? 1 : fileDefaults + keptDefaults
    if (!bad && defaults > max) {
      err('pilihan', first.n, 'Default', 'too_many_defaults', { max })
      bad = true
    }
    fileGroups.set(gkey, { ref: groupRef, name: first.group })
    if (bad) continue
    if (existing) {
      liveGroupOf.set(gkey, existing)
      const update: NonNullable<GroupPlan['update']> = {}
      if (existing.name !== first.group) update.name = first.group
      if (existing.selection !== selection) update.selection = selection
      if (existing.min_select !== min) update.min_select = min
      if (existing.max_select !== max) update.max_select = max
      const changed = Object.keys(update).length > 0
      if (changed) t.groups.update++
      else t.groups.unchanged++
      plan.groups.push({
        ref: groupRef,
        name: first.group,
        create: null,
        update: changed ? update : null,
        createOptions,
        updateOptions,
      })
    } else {
      t.groups.create++
      plan.groups.push({
        ref: groupRef,
        name: first.group,
        create: { selection, min_select: min, max_select: max, sort: nextGroupSort++ },
        update: null,
        createOptions,
        updateOptions,
      })
    }
  }

  const groupRef = (sheet: SheetKey, n: number, column: string, name: string): Ref | null => {
    const key = nameKey(name)
    const fromFile = fileGroups.get(key)
    if (fromFile) return fromFile.ref
    const found = findLive(snap.groups, name)
    if (found.kind === 'one') return { id: found.row.id }
    err(sheet, n, column, found.kind === 'many' ? 'ambiguous_name' : 'unknown_group', { name })
    return null
  }

  // ---- Menu ---------------------------------------------------------------
  const resolveGroupList = (row: MenuRow): Ref[] | null => {
    const refs: Ref[] = []
    let ok = true
    for (const name of row.groups) {
      const ref = groupRef('menu', row.n, 'Pilihan', name)
      if (ref) refs.push(ref)
      else ok = false
    }
    if (refs.length > MAX_GROUPS_PER_ITEM) {
      err('menu', row.n, 'Pilihan', 'too_many_groups', { max: MAX_GROUPS_PER_ITEM })
      ok = false
    }
    return ok ? refs : null
  }

  const fileCategories = new Map<string, Ref>()
  let nextCategorySort = Math.max(-1, ...snap.categories.map((c) => c.sort)) + 1
  const fileItems = new Map<string, { ref: Ref; name: string; existing: SnapItem | null }>()
  let nextItemSort = Math.max(-1, ...snap.items.map((i) => i.sort)) + 1
  for (const row of parsed.menu ?? []) {
    const ckey = nameKey(row.category)
    let category = fileCategories.get(ckey) ?? null
    if (!category) {
      const found = findLive(snap.categories, row.category)
      if (found.kind === 'many') {
        err('menu', row.n, 'Kategori', 'ambiguous_name', { name: row.category })
        continue
      }
      if (found.kind === 'one') {
        category = { id: found.row.id }
        t.categories.unchanged++
      } else {
        if (hasArchived(snap.categories, row.category)) warn('menu', row.n, 'Kategori', 'archived_name')
        plan.categoryCreates.push({ key: ckey, name: row.category, sort: nextCategorySort++ })
        t.categories.create++
        category = { key: ckey }
      }
      fileCategories.set(ckey, category)
    }
    const groups = resolveGroupList(row)
    const found = findLive(snap.items, row.name)
    if (found.kind === 'many') {
      err('menu', row.n, 'Nama', 'ambiguous_name')
      continue
    }
    if (groups === null) continue
    const ikey = nameKey(row.name)
    if (found.kind === 'one') {
      const item = found.row
      const patch: ItemUpdate['patch'] = {}
      if (item.name !== row.name) patch.name = row.name
      if (!sameRef(category, { id: item.category_id })) patch.category = category
      if (item.price !== row.price) patch.price = row.price
      if (row.color !== null && row.color !== item.color) patch.color = row.color
      const groupsChanged =
        groups.length !== item.group_ids.length ||
        groups.some((g, i) => item.group_ids[i] === undefined || !sameRef(g, { id: item.group_ids[i] }))
      if (Object.keys(patch).length > 0) plan.itemUpdates.push({ id: item.id, patch })
      if (groupsChanged) plan.itemGroups.push({ item: { id: item.id }, groups })
      if (Object.keys(patch).length > 0 || groupsChanged) t.items.update++
      else t.items.unchanged++
      fileItems.set(ikey, { ref: { id: item.id }, name: row.name, existing: item })
    } else {
      if (hasArchived(snap.items, row.name)) warn('menu', row.n, 'Nama', 'archived_name')
      plan.itemCreates.push({
        key: ikey,
        name: row.name,
        category,
        price: row.price,
        color: row.color ?? 'neutral',
        sort: nextItemSort++,
      })
      if (groups.length > 0) plan.itemGroups.push({ item: { key: ikey }, groups })
      t.items.create++
      fileItems.set(ikey, { ref: { key: ikey }, name: row.name, existing: null })
    }
  }

  // ---- Resep --------------------------------------------------------------
  const ingredientName = new Map(snap.ingredients.map((i) => [i.id, i.name]))
  for (const [ikey, rows] of groupBy(parsed.resep ?? [], (r: ResepRow) => nameKey(r.item))) {
    const first = firstOf(rows)
    let item = fileItems.get(ikey) ?? null
    if (!item) {
      const found = findLive(snap.items, first.item)
      if (found.kind !== 'one') {
        for (const r of rows) {
          err('resep', r.n, 'Menu', found.kind === 'many' ? 'ambiguous_name' : 'unknown_item', {
            name: first.item,
          })
        }
        continue
      }
      item = { ref: { id: found.row.id }, name: found.row.name, existing: found.row }
    }
    if (rows.length > MAX_RECIPE_LINES) {
      err('resep', first.n, 'Menu', 'too_many_lines', { max: MAX_RECIPE_LINES })
      continue
    }
    const current = item.existing ? (snap.recipes.get(item.existing.id) ?? []) : []
    const used = new Set(current.map((l) => l.ingredient_id))
    const lines: RecipeLinePlan[] = []
    let ok = true
    for (const r of rows) {
      const ing = ingredientRef('resep', r.n, 'Bahan', r.ingredient, used)
      if (!ing) ok = false
      else lines.push({ ingredient: ing.ref, name: ing.name, qty: r.qty })
    }
    if (!ok) continue
    const unchanged =
      item.existing !== null &&
      current.length === lines.length &&
      lines.every((l) =>
        current.some((c) => sameRef(l.ingredient, { id: c.ingredient_id }) && c.qty === l.qty),
      )
    if (unchanged) {
      t.recipes.unchanged++
      continue
    }
    if (item.existing && current.length > 0) t.recipes.update++
    else t.recipes.create++
    plan.recipes.push({
      item: item.ref,
      itemName: item.name,
      before: item.existing
        ? current.map((c) => ({ name: ingredientName.get(c.ingredient_id) ?? '', qty: c.qty }))
        : null,
      lines,
    })
  }

  // ---- Efek pilihan -------------------------------------------------------
  for (const [okey, rows] of groupBy(
    parsed.efek ?? [],
    (r: EfekRow) => `${nameKey(r.group)}${SEP}${nameKey(r.option)}`,
  )) {
    const first = firstOf(rows)
    const group = groupRef('efek', first.n, 'Grup', first.group)
    if (!group) continue
    let option: Ref | null = fileOptions.get(okey) ?? null
    let optionId: string | null = option && 'id' in option ? option.id : null
    if (!option) {
      const liveGroup =
        liveGroupOf.get(nameKey(first.group)) ??
        ('id' in group ? snap.groups.find((g) => g.id === group.id) : undefined)
      const hits = (liveGroup?.options ?? []).filter(
        (o) => !o.archived && nameKey(o.name) === nameKey(first.option),
      )
      if (hits.length !== 1 || !hits[0]) {
        err('efek', first.n, 'Opsi', hits.length > 1 ? 'ambiguous_name' : 'unknown_option', {
          name: first.option,
        })
        continue
      }
      option = { id: hits[0].id }
      optionId = hits[0].id
    }
    if (rows.length > MAX_EFFECTS_PER_OPTION) {
      err('efek', first.n, 'Opsi', 'too_many_effects', { max: MAX_EFFECTS_PER_OPTION })
      continue
    }
    const current = optionId ? (snap.effects.get(optionId) ?? []) : []
    const used = new Set(current.flatMap((e) => [e.ingredient_id, e.target_ingredient_id ?? '']))
    const effects: EffectPlan[] = []
    let ok = true
    for (const r of rows) {
      const ing = ingredientRef('efek', r.n, 'Bahan', r.ingredient, used)
      const target = r.target === null ? null : ingredientRef('efek', r.n, 'Bahan diganti', r.target, used)
      if (!ing || (r.target !== null && !target)) {
        ok = false
        continue
      }
      effects.push({ effect: r.effect, ingredient: ing.ref, target: target?.ref ?? null, qty: r.qty })
    }
    if (!ok) continue
    const unchanged =
      optionId !== null &&
      current.length === effects.length &&
      effects.every((e, i) => {
        const c = current[i]
        if (!c) return false
        return (
          c.effect === e.effect &&
          sameRef(e.ingredient, { id: c.ingredient_id }) &&
          (e.target === null
            ? c.target_ingredient_id === null
            : c.target_ingredient_id !== null && sameRef(e.target, { id: c.target_ingredient_id })) &&
          c.qty === e.qty
        )
      })
    if (unchanged) {
      t.effects.unchanged++
      continue
    }
    if (current.length > 0) t.effects.update++
    else t.effects.create++
    plan.effects.push({ option, group, effects })
  }

  // ---- Summary ------------------------------------------------------------
  const rowsOf: Record<SheetKey, number> = {
    bahan: parsed.bahan?.length ?? 0,
    menu: parsed.menu?.length ?? 0,
    pilihan: parsed.pilihan?.length ?? 0,
    efek: parsed.efek?.length ?? 0,
    resep: parsed.resep?.length ?? 0,
  }
  const entitiesOf: Record<SheetKey, Tally[]> = {
    bahan: [t.ingredients, t.stock_in],
    menu: [t.categories, t.items],
    pilihan: [t.groups, t.options],
    efek: [t.effects],
    resep: [t.recipes],
  }
  const sheets = (Object.keys(rowsOf) as SheetKey[])
    .filter((k) => parsed[k] !== null)
    .map((sheet) => ({
      sheet,
      rows: rowsOf[sheet],
      errors: new Set(errors.filter((e) => e.sheet === sheet).map((e) => e.row)).size,
      entities: entitiesOf[sheet],
    }))
  return { plan, sheets, errors, warnings }
}

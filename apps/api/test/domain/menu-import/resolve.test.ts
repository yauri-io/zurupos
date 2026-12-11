// The cross-sheet resolver (SPEC §20.6): name matching, archived names,
// replace semantics for recipes, effects and item groups, group rules, and an
// unchanged file being all unchanged.
import { describe, expect, it } from 'vitest'
import { analyseWorkbook } from '../../../src/domain/menu-import/analyse.js'
import type { Snapshot } from '../../../src/domain/menu-import/types.js'
import { BAHAN, EFEK, MENU, PILIHAN, RESEP, sheet, type In } from './helpers.js'

const ing = (id: string, name: string, extra: Partial<Snapshot['ingredients'][number]> = {}) => ({
  id,
  name,
  base_unit: 'g' as const,
  low_stock_threshold: '0',
  purchase_unit_name: null,
  purchase_unit_size: null,
  archived: false,
  ...extra,
})

// A shop with Kopi Susu (beans 18, milk 150), group Ukuran (Regular*, Large), Large adds milk 50.
const shop = (): Snapshot => ({
  ingredients: [
    ing('i-beans', 'Biji Kopi'),
    ing('i-milk', 'Susu Segar', { base_unit: 'ml' }),
    ing('i-old', 'Sirup Lama', { archived: true }),
  ],
  categories: [
    { id: 'c-kopi', name: 'Kopi', sort: 0, archived: false },
    { id: 'c-old', name: 'Musiman', sort: 1, archived: true },
  ],
  items: [
    {
      id: 'm-kopi',
      category_id: 'c-kopi',
      name: 'Kopi Susu',
      price: 25000n,
      color: 'amber',
      sort: 0,
      archived: false,
      group_ids: ['g-size'],
    },
    {
      id: 'm-dup1',
      category_id: 'c-kopi',
      name: 'Latte',
      price: 28000n,
      color: 'neutral',
      sort: 1,
      archived: false,
      group_ids: [],
    },
    {
      id: 'm-dup2',
      category_id: 'c-kopi',
      name: 'latte',
      price: 28000n,
      color: 'neutral',
      sort: 2,
      archived: false,
      group_ids: [],
    },
    {
      id: 'm-gone',
      category_id: 'c-kopi',
      name: 'Es Kopi Lama',
      price: 15000n,
      color: 'neutral',
      sort: 3,
      archived: true,
      group_ids: [],
    },
  ],
  groups: [
    {
      id: 'g-size',
      name: 'Ukuran',
      selection: 'single',
      min_select: 1,
      max_select: 1,
      sort: 0,
      archived: false,
      options: [
        { id: 'o-reg', name: 'Regular', price_delta: 0n, is_default: true, sort: 0, archived: false },
        { id: 'o-large', name: 'Large', price_delta: 5000n, is_default: false, sort: 1, archived: false },
      ],
    },
  ],
  recipes: new Map([
    [
      'm-kopi',
      [
        { ingredient_id: 'i-beans', qty: '18' },
        { ingredient_id: 'i-milk', qty: '150' },
      ],
    ],
    ['m-dup1', [{ ingredient_id: 'i-old', qty: '10' }]],
  ]),
  effects: new Map([
    ['o-large', [{ effect: 'add' as const, ingredient_id: 'i-milk', target_ingredient_id: null, qty: '50' }]],
  ]),
})

const run = (sheets: Record<string, In[][]>, snap: Snapshot = shop()) =>
  analyseWorkbook(
    Object.entries(sheets).map(([name, rows]) => sheet(name, rows)),
    snap,
  )

const codes = (issues: { sheet: string | null; row: number | null; code: string }[]) =>
  issues.map((i) => [i.sheet, i.row, i.code])

const entity = (a: ReturnType<typeof run>, name: string) =>
  a.sheets.flatMap((s) => s.entities).find((e) => e.entity === name)

describe('name matching', () => {
  it('matches existing rows case-insensitively and updates only what changed', () => {
    const a = run({
      Bahan: [BAHAN, ['biji kopi', 'g', 500], ['Gula Aren', 'ml']],
      Menu: [MENU, ['KOPI', 'kopi susu', 27000, null, 'ukuran'], ['Teh', 'Teh Tarik', 15000]],
    })
    expect(a.errors).toEqual([])
    expect(a.plan.ingredientUpdates).toEqual([
      { id: 'i-beans', patch: { name: 'biji kopi', low_stock_threshold: '500' } },
    ])
    expect(a.plan.ingredientCreates.map((c) => c.name)).toEqual(['Gula Aren'])
    expect(a.plan.categoryCreates).toEqual([{ key: 'teh', name: 'Teh', sort: 2 }])
    expect(a.plan.itemUpdates).toEqual([{ id: 'm-kopi', patch: { name: 'kopi susu', price: 27000n } }])
    // Same groups in the same order: no group change.
    expect(a.plan.itemGroups).toEqual([])
    expect(a.plan.itemCreates).toEqual([
      {
        key: 'teh tarik',
        name: 'Teh Tarik',
        category: { key: 'teh' },
        price: 15000n,
        color: 'neutral',
        sort: 4,
      },
    ])
    expect(entity(a, 'items')).toEqual({ entity: 'items', create: 1, update: 1, unchanged: 0 })
  })

  it('an ambiguous name (two live items) is an error, not a guess', () => {
    const a = run({ Menu: [MENU, ['Kopi', 'LATTE', 30000]] })
    expect(codes(a.errors)).toEqual([['menu', 2, 'ambiguous_name']])
    expect(a.ok).toBe(false)
  })

  it('an ingredient with another unit is refused', () => {
    const a = run({ Bahan: [BAHAN, ['Biji Kopi', 'ml']] })
    expect(codes(a.errors)).toEqual([['bahan', 2, 'unit_differs']])
  })
})

describe('archived names', () => {
  it('are not revived: a new row is created and the preview warns', () => {
    const a = run({
      Bahan: [BAHAN, ['Sirup Lama', 'ml']],
      Menu: [MENU, ['Musiman', 'Es Kopi Lama', 15000]],
    })
    expect(a.errors).toEqual([])
    expect(codes(a.warnings)).toEqual([
      ['bahan', 2, 'archived_name'],
      ['menu', 2, 'archived_name'],
      ['menu', 2, 'archived_name'],
    ])
    expect(a.plan.ingredientCreates.map((c) => c.name)).toEqual(['Sirup Lama'])
    expect(a.plan.categoryCreates.map((c) => c.name)).toEqual(['Musiman'])
    expect(a.plan.itemCreates.map((c) => c.name)).toEqual(['Es Kopi Lama'])
  })

  it('an archived ingredient can stay in a recipe that already uses it, not be added to another', () => {
    const keep = run({ Resep: [RESEP, ['Kopi Susu', 'Biji Kopi', 18], ['Kopi Susu', 'Susu Segar', 150]] })
    expect(keep.errors).toEqual([])
    const snap = shop()
    snap.items = snap.items.filter((i) => i.id !== 'm-dup2')
    const stays = run({ Resep: [RESEP, ['Latte', 'Sirup Lama', 12]] }, snap)
    expect(stays.errors).toEqual([])
    const added = run({ Resep: [RESEP, ['Kopi Susu', 'Sirup Lama', 5]] })
    expect(codes(added.errors)).toEqual([['resep', 2, 'ingredient_archived']])
  })
})

describe('replace semantics', () => {
  it('a listed item gets exactly the file lines; the preview has before and after', () => {
    const a = run({ Resep: [RESEP, ['Kopi Susu', 'Biji Kopi', 20]] })
    expect(a.plan.recipes).toEqual([
      {
        item: { id: 'm-kopi' },
        itemName: 'Kopi Susu',
        before: [
          { name: 'Biji Kopi', qty: '18' },
          { name: 'Susu Segar', qty: '150' },
        ],
        lines: [{ ingredient: { id: 'i-beans' }, name: 'Biji Kopi', qty: '20' }],
      },
    ])
    expect(entity(a, 'recipes')).toEqual({ entity: 'recipes', create: 0, update: 1, unchanged: 0 })
  })

  it('the same lines in another order are unchanged', () => {
    const a = run({ Resep: [RESEP, ['Kopi Susu', 'Susu Segar', '150.000'], ['Kopi Susu', 'Biji Kopi', 18]] })
    expect(a.plan.recipes).toEqual([])
    expect(entity(a, 'recipes')?.unchanged).toBe(1)
  })

  it("an option's effects and an item's group list are replaced", () => {
    const a = run({
      'Efek pilihan': [EFEK, ['Ukuran', 'Large', 'tambah', 'Susu Segar', null, 60]],
      Menu: [MENU, ['Kopi', 'Kopi Susu', 25000, 'amber', null]],
    })
    expect(a.plan.effects).toEqual([
      {
        option: { id: 'o-large' },
        group: { id: 'g-size' },
        effects: [{ effect: 'add', ingredient: { id: 'i-milk' }, target: null, qty: '60' }],
      },
    ])
    // A blank Pilihan cell takes the item's groups off.
    expect(a.plan.itemGroups).toEqual([{ item: { id: 'm-kopi' }, groups: [] }])
  })

  it('new names across sheets resolve to what this file creates', () => {
    const a = run({
      Bahan: [BAHAN, ['Susu Oat', 'ml', null, null, null, 6000, 270000]],
      Pilihan: [
        PILIHAN,
        ['Susu', 'satu', 1, 1, 'Susu segar', 0, 'ya'],
        ['Susu', null, null, null, 'Oat milk', 6000],
      ],
      'Efek pilihan': [EFEK, ['Susu', 'Oat milk', 'ganti', 'Susu Oat', 'Susu Segar']],
      Menu: [MENU, ['Kopi', 'Kopi Oat', 30000, null, 'Susu, Ukuran']],
      Resep: [RESEP, ['Kopi Oat', 'Biji Kopi', 18], ['Kopi Oat', 'Susu Oat', 150]],
    })
    expect(a.errors).toEqual([])
    expect(a.plan.stockIns).toEqual([
      { ingredient: { key: 'susu oat' }, name: 'Susu Oat', qty: '6000', total_cost: 270000n },
    ])
    expect(a.plan.effects[0]).toEqual({
      option: { key: 'susu\u0000oat milk' },
      group: { key: 'susu' },
      effects: [{ effect: 'replace', ingredient: { key: 'susu oat' }, target: { id: 'i-milk' }, qty: null }],
    })
    expect(a.plan.itemGroups).toEqual([
      { item: { key: 'kopi oat' }, groups: [{ key: 'susu' }, { id: 'g-size' }] },
    ])
    expect(a.plan.recipes[0]?.lines.map((l) => l.ingredient)).toEqual([
      { id: 'i-beans' },
      { key: 'susu oat' },
    ])
  })

  it('unknown items, groups, options and ingredients are errors', () => {
    const a = run({
      Menu: [MENU, ['Kopi', 'Kopi Susu', 25000, null, 'Topping']],
      'Efek pilihan': [EFEK, ['Ukuran', 'Jumbo', 'tambah', 'Biji Kopi', null, 5]],
      Resep: [RESEP, ['Kopi Hantu', 'Biji Kopi', 18], ['Kopi Susu', 'Madu', 5]],
    })
    expect(codes(a.errors)).toEqual([
      ['efek', 2, 'unknown_option'],
      ['menu', 2, 'unknown_group'],
      ['resep', 2, 'unknown_item'],
      ['resep', 3, 'unknown_ingredient'],
    ])
  })
})

describe('groups', () => {
  it('single-select groups: max is 1 and one default at most', () => {
    const a = run({
      Pilihan: [
        PILIHAN,
        ['Gula', 'satu', 0, 2, 'Normal'],
        ['Es', 'satu', null, null, 'Normal', 0, 'ya'],
        ['Es', null, null, null, 'Panas', 0, 'ya'],
      ],
    })
    expect(codes(a.errors)).toEqual([
      ['pilihan', 2, 'single_select_max_one'],
      ['pilihan', 3, 'too_many_defaults'],
    ])
  })

  it("a new default in a single group replaces the shop's old one; multiple groups count kept defaults", () => {
    const a = run({ Pilihan: [PILIHAN, ['Ukuran', null, null, null, 'Large', 5000, 'ya']] })
    expect(a.errors).toEqual([])
    expect(a.plan.groups[0]?.updateOptions).toEqual([{ id: 'o-large', patch: { is_default: true } }])
    const snap = shop()
    const g = snap.groups[0]
    if (!g) throw new Error('no group')
    snap.groups[0] = { ...g, selection: 'multiple', min_select: 0, max_select: 1 }
    const b = run({ Pilihan: [PILIHAN, ['Ukuran', null, null, null, 'Large', 5000, 'ya']] }, snap)
    expect(codes(b.errors)).toEqual([['pilihan', 2, 'too_many_defaults']])
  })

  it('min above max, and a new multiple group gets max = number of options', () => {
    const a = run({ Pilihan: [PILIHAN, ['Topping', 'banyak', 3, 2, 'Boba']] })
    expect(codes(a.errors)).toEqual([['pilihan', 2, 'min_greater_than_max']])
    const b = run({
      Pilihan: [PILIHAN, ['Topping', 'banyak', null, null, 'Boba'], ['Topping', null, null, null, 'Jelly']],
    })
    expect(b.plan.groups[0]?.create).toEqual({ selection: 'multiple', min_select: 0, max_select: 2, sort: 1 })
  })
})

describe('an unchanged file', () => {
  it('is all unchanged and plans nothing', () => {
    const a = run({
      Bahan: [BAHAN, ['Biji Kopi', 'g', 0], ['Susu Segar', 'ml']],
      Menu: [MENU, ['Kopi', 'Kopi Susu', 25000, 'amber', 'Ukuran']],
      Pilihan: [
        PILIHAN,
        ['Ukuran', 'satu', 1, 1, 'Regular', 0, 'ya'],
        ['Ukuran', 'satu', 1, 1, 'Large', 5000, null],
      ],
      'Efek pilihan': [EFEK, ['Ukuran', 'Large', 'tambah', 'Susu Segar', null, 50]],
      Resep: [RESEP, ['Kopi Susu', 'Biji Kopi', 18], ['Kopi Susu', 'Susu Segar', 150]],
    })
    expect(a.errors).toEqual([])
    expect(a.sheets.flatMap((s) => s.entities).filter((e) => e.create + e.update > 0)).toEqual([])
    const { groups, ...rest } = a.plan
    expect(Object.values(rest).every((list) => list.length === 0)).toBe(true)
    expect(groups.map((g) => [g.create, g.update, g.createOptions, g.updateOptions])).toEqual([
      [null, null, [], []],
    ])
  })
})

describe('the file as a whole', () => {
  it('a workbook with none of the sheets is an error; other sheets are ignored', () => {
    const a = run({ Catatan: [['apa saja']] })
    expect(codes(a.errors)).toEqual([[null, null, 'no_known_sheets']])
  })

  it('counts rows and rows with errors per sheet', () => {
    const a = run({
      Menu: [MENU, ['Kopi', 'A', 1000], ['Kopi', 'B', 'x'], ['Kopi', 'C', 1000, null, 'Nope']],
    })
    expect(a.sheets).toEqual([
      {
        sheet: 'menu',
        rows: 3,
        errors: 2,
        entities: [
          { entity: 'categories', create: 0, update: 0, unchanged: 1 },
          { entity: 'items', create: 1, update: 0, unchanged: 0 },
        ],
      },
    ])
  })
})

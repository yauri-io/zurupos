// *Resep* sheet: recipe lines, one per row (SPEC §20.6). An item listed here
// gets exactly these lines; items not listed keep theirs.
import { nameKey, parseName, parseQtyCell } from './cells.js'
import { readTable, rowReader, type Column } from './table.js'
import type { Issue, RawSheet, ResepRow } from './types.js'

export const RESEP_COLUMNS: Column[] = [
  { key: 'item', header: 'Menu', required: true },
  { key: 'ingredient', header: 'Bahan', required: true },
  { key: 'qty', header: 'Jumlah', required: true },
]

// recipes/schemas.ts PutRecipeBody maxItems.
export const MAX_RECIPE_LINES = 50

export const parseResep = (sheet: RawSheet): { rows: ResepRow[]; issues: Issue[] } => {
  const { records, issues } = readTable(sheet, 'resep', RESEP_COLUMNS)
  const rows: ResepRow[] = []
  const seen = new Map<string, number>()
  for (const rec of records) {
    const r = rowReader('resep', RESEP_COLUMNS, rec, issues)
    const item = r.take('item', (c) => parseName(c, 80), '')
    const ingredient = r.take('ingredient', (c) => parseName(c, 80), '')
    const qty = r.take('qty', (c) => parseQtyCell(c), '')
    if (item && ingredient) {
      const k = `${nameKey(item)}\u0000${nameKey(ingredient)}`
      const first = seen.get(k)
      if (first !== undefined) r.problem('ingredient', 'duplicate_ingredient', { first })
      else seen.set(k, rec.n)
    }
    if (!r.failed) rows.push({ n: rec.n, item, ingredient, qty })
  }
  return { rows, issues }
}

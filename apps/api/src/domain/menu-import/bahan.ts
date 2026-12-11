// *Bahan* sheet: ingredients, their purchase unit, and an optional opening
// stock-in (SPEC §20.6).
import {
  blankOr,
  nameKey,
  parseMoney,
  parseName,
  parseOptionalName,
  parseQtyCell,
  parseWord,
  isBlank,
} from './cells.js'
import { readTable, rowReader, type Column } from './table.js'
import type { BahanRow, BaseUnit, Issue, RawSheet } from './types.js'

export const BAHAN_COLUMNS: Column[] = [
  { key: 'name', header: 'Nama', required: true },
  { key: 'unit', header: 'Satuan', required: true },
  { key: 'threshold', header: 'Batas menipis' },
  { key: 'purchaseName', header: 'Kemasan beli' },
  { key: 'purchaseSize', header: 'Isi kemasan' },
  { key: 'stockQty', header: 'Stok masuk' },
  { key: 'totalCost', header: 'Harga beli total' },
]

export const UNIT_WORDS: Record<string, BaseUnit> = {
  g: 'g',
  gr: 'g',
  gram: 'g',
  ml: 'ml',
  mililiter: 'ml',
  pcs: 'pcs',
  pc: 'pcs',
  buah: 'pcs',
}

export const parseBahan = (sheet: RawSheet): { rows: BahanRow[]; issues: Issue[] } => {
  const { records, issues } = readTable(sheet, 'bahan', BAHAN_COLUMNS)
  const rows: BahanRow[] = []
  const seen = new Map<string, number>()
  for (const rec of records) {
    const r = rowReader('bahan', BAHAN_COLUMNS, rec, issues)
    const name = r.take('name', (c) => parseName(c, 80), '')
    const unit = r.take('unit', (c) => parseWord(c, UNIT_WORDS), null)
    if (unit === null && isBlank(rec.get('unit'))) r.problem('unit', 'required')
    const threshold = r.take(
      'threshold',
      blankOr((c) => parseQtyCell(c, { allowZero: true })),
      null,
    )
    const purchaseName = r.take('purchaseName', (c) => parseOptionalName(c, 40), null)
    const purchaseSize = r.take('purchaseSize', blankOr(parseQtyCell), null)
    if (!r.failed && (purchaseName === null) !== (purchaseSize === null)) {
      r.problem(purchaseName === null ? 'purchaseName' : 'purchaseSize', 'purchase_unit_pair')
    }
    const stockBlank = isBlank(rec.get('stockQty'))
    const costBlank = isBlank(rec.get('totalCost'))
    let stockIn: BahanRow['stockIn'] = null
    if (!stockBlank || !costBlank) {
      if (costBlank) r.problem('totalCost', 'cost_needed_with_stock')
      else if (stockBlank) r.problem('stockQty', 'stock_needed_with_cost')
      else {
        const qty = r.take('stockQty', (c) => parseQtyCell(c), '')
        const totalCost = r.take('totalCost', parseMoney, 0n)
        stockIn = { qty, totalCost }
      }
    }
    if (name) {
      const first = seen.get(nameKey(name))
      if (first !== undefined) r.problem('name', 'duplicate_name', { first })
      else seen.set(nameKey(name), rec.n)
    }
    if (!r.failed && unit !== null) {
      rows.push({ n: rec.n, name, unit, threshold, purchaseName, purchaseSize, stockIn })
    }
  }
  return { rows, issues }
}

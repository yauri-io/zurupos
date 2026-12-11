// Shared shapes of the menu import (SPEC §20.6). Pure data: the parsed sheets,
// the shop as it is now (the snapshot), and the problems found.

export type SheetKey = 'bahan' | 'menu' | 'pilihan' | 'efek' | 'resep'

// Sheet names in the workbook, in template order.
export const SHEET_NAMES: Record<SheetKey, string> = {
  bahan: 'Bahan',
  menu: 'Menu',
  pilihan: 'Pilihan',
  efek: 'Efek pilihan',
  resep: 'Resep',
}

export type BaseUnit = 'g' | 'ml' | 'pcs'
export type Selection = 'single' | 'multiple'
export type EffectKind = 'add' | 'remove' | 'replace'

// A problem with a cell, a row or a whole sheet. `code` is translated by the
// dashboard (id/en); `params` fill its placeholders.
export type Issue = {
  sheet: SheetKey | null
  row: number | null
  column: string | null
  code: string
  params?: Record<string, string | number>
}

// Cell text as the reader gives it; `numeric` when the spreadsheet stored a number.
export type CellValue = { text: string; numeric: boolean }
export type Row = { n: number; cells: (CellValue | null)[] }
export type RawSheet = { name: string; rows: Row[]; tooManyRows: boolean }

// --- Parsed rows. Quantities are canonical decimal strings, money bigints. ---

export type BahanRow = {
  n: number
  name: string
  unit: BaseUnit
  threshold: string | null
  purchaseName: string | null
  purchaseSize: string | null
  stockIn: { qty: string; totalCost: bigint } | null
}

export type MenuRow = {
  n: number
  category: string
  name: string
  price: bigint
  color: string | null
  groups: string[]
}

export type PilihanRow = {
  n: number
  group: string
  selection: Selection | null
  min: number | null
  max: number | null
  option: string
  priceDelta: bigint
  isDefault: boolean
}

export type EfekRow = {
  n: number
  group: string
  option: string
  effect: EffectKind
  ingredient: string
  target: string | null
  qty: string | null
}

export type ResepRow = { n: number; item: string; ingredient: string; qty: string }

export type ParsedWorkbook = {
  bahan: BahanRow[] | null
  menu: MenuRow[] | null
  pilihan: PilihanRow[] | null
  efek: EfekRow[] | null
  resep: ResepRow[] | null
}

// --- The shop now, archived rows included. ---

export type SnapIngredient = {
  id: string
  name: string
  base_unit: BaseUnit
  low_stock_threshold: string
  purchase_unit_name: string | null
  purchase_unit_size: string | null
  archived: boolean
}
export type SnapCategory = { id: string; name: string; sort: number; archived: boolean }
export type SnapItem = {
  id: string
  category_id: string
  name: string
  price: bigint
  color: string
  sort: number
  archived: boolean
  group_ids: string[]
}
export type SnapOption = {
  id: string
  name: string
  price_delta: bigint
  is_default: boolean
  sort: number
  archived: boolean
}
export type SnapGroup = {
  id: string
  name: string
  selection: Selection
  min_select: number
  max_select: number
  sort: number
  archived: boolean
  options: SnapOption[]
}
export type SnapLine = { ingredient_id: string; qty: string }
export type SnapEffect = {
  effect: EffectKind
  ingredient_id: string
  target_ingredient_id: string | null
  qty: string | null
}

export type Snapshot = {
  ingredients: SnapIngredient[]
  categories: SnapCategory[]
  items: SnapItem[]
  groups: SnapGroup[]
  recipes: Map<string, SnapLine[]>
  effects: Map<string, SnapEffect[]>
}

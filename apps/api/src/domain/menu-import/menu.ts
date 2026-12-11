// *Menu* sheet: items with their category, price, tile colour and modifier
// groups in order (SPEC §20.6).
import { blankOr, nameKey, parseMoney, parseName, parseNameList, parseWord } from './cells.js'
import { readTable, rowReader, type Column } from './table.js'
import type { Issue, MenuRow, RawSheet } from './types.js'

export const MENU_COLUMNS: Column[] = [
  { key: 'category', header: 'Kategori', required: true },
  { key: 'name', header: 'Nama', required: true },
  { key: 'price', header: 'Harga', aliases: ['Harga (Rp)'], required: true },
  { key: 'color', header: 'Warna' },
  { key: 'groups', header: 'Pilihan' },
]

// Tile colours (items/schemas.ts ITEM_COLORS), in English or Bahasa.
export const COLOR_WORDS: Record<string, string> = {
  neutral: 'neutral',
  abu: 'neutral',
  red: 'red',
  merah: 'red',
  orange: 'orange',
  oranye: 'orange',
  jingga: 'orange',
  amber: 'amber',
  yellow: 'yellow',
  kuning: 'yellow',
  lime: 'lime',
  green: 'green',
  hijau: 'green',
  teal: 'teal',
  sky: 'sky',
  blue: 'blue',
  biru: 'blue',
  indigo: 'indigo',
  violet: 'violet',
  ungu: 'violet',
  pink: 'pink',
  'merah muda': 'pink',
  brown: 'brown',
  cokelat: 'brown',
  coklat: 'brown',
}

export const MAX_GROUPS_PER_ITEM = 20

export const parseMenu = (sheet: RawSheet): { rows: MenuRow[]; issues: Issue[] } => {
  const { records, issues } = readTable(sheet, 'menu', MENU_COLUMNS)
  const rows: MenuRow[] = []
  const seen = new Map<string, number>()
  for (const rec of records) {
    const r = rowReader('menu', MENU_COLUMNS, rec, issues)
    const category = r.take('category', (c) => parseName(c, 60), '')
    const name = r.take('name', (c) => parseName(c, 80), '')
    const price = r.take('price', parseMoney, 0n)
    const color = r.take(
      'color',
      blankOr((c) => parseWord(c, COLOR_WORDS)),
      null,
    )
    const groups = r.take('groups', (c) => parseNameList(c, 60), [])
    const keys = groups.map(nameKey)
    if (new Set(keys).size !== keys.length) r.problem('groups', 'duplicate_group')
    if (groups.length > MAX_GROUPS_PER_ITEM)
      r.problem('groups', 'too_many_groups', { max: MAX_GROUPS_PER_ITEM })
    if (name) {
      const first = seen.get(nameKey(name))
      if (first !== undefined) r.problem('name', 'duplicate_name', { first })
      else seen.set(nameKey(name), rec.n)
    }
    if (!r.failed) rows.push({ n: rec.n, category, name, price, color, groups })
  }
  return { rows, issues }
}

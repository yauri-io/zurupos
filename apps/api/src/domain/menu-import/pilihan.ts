// *Pilihan* sheet: one row per option; the group's kind and min/max may be
// given on any of its rows but must agree (SPEC §20.6).
import { nameKey, parseCount, parseName, parseOptionalMoney, parseWord, parseYes } from './cells.js'
import { readTable, rowReader, type Column } from './table.js'
import type { Issue, PilihanRow, RawSheet, Selection } from './types.js'

export const PILIHAN_COLUMNS: Column[] = [
  { key: 'group', header: 'Grup', required: true },
  { key: 'selection', header: 'Jenis' },
  { key: 'min', header: 'Min' },
  { key: 'max', header: 'Maks', aliases: ['Max'] },
  { key: 'option', header: 'Opsi', required: true },
  { key: 'priceDelta', header: 'Tambahan harga', aliases: ['Tambahan harga (Rp)'] },
  { key: 'isDefault', header: 'Default' },
]

export const SELECTION_WORDS: Record<string, Selection> = {
  satu: 'single',
  single: 'single',
  banyak: 'multiple',
  multiple: 'multiple',
}

// modifiers/schemas.ts SelectCount.
export const MAX_SELECT = 50

export const parsePilihan = (sheet: RawSheet): { rows: PilihanRow[]; issues: Issue[] } => {
  const { records, issues } = readTable(sheet, 'pilihan', PILIHAN_COLUMNS)
  const rows: PilihanRow[] = []
  const seen = new Map<string, number>()
  const groupFacts = new Map<
    string,
    { selection: Selection | null; min: number | null; max: number | null }
  >()
  for (const rec of records) {
    const r = rowReader('pilihan', PILIHAN_COLUMNS, rec, issues)
    const group = r.take('group', (c) => parseName(c, 60), '')
    const selection = r.take('selection', (c) => parseWord(c, SELECTION_WORDS), null)
    const min = r.take('min', (c) => parseCount(c, MAX_SELECT), null)
    const max = r.take('max', (c) => parseCount(c, MAX_SELECT), null)
    const option = r.take('option', (c) => parseName(c, 60), '')
    const priceDelta = r.take('priceDelta', parseOptionalMoney, 0n)
    const isDefault = r.take('isDefault', parseYes, false)
    if (group) {
      const g = nameKey(group)
      const facts = groupFacts.get(g) ?? { selection: null, min: null, max: null }
      const clash = (k: 'selection' | 'min' | 'max', v: Selection | number | null) =>
        v !== null && facts[k] !== null && facts[k] !== v
      if (clash('selection', selection)) r.problem('selection', 'group_fields_differ')
      if (clash('min', min)) r.problem('min', 'group_fields_differ')
      if (clash('max', max)) r.problem('max', 'group_fields_differ')
      groupFacts.set(g, {
        selection: facts.selection ?? selection,
        min: facts.min ?? min,
        max: facts.max ?? max,
      })
      if (option) {
        const k = `${g}\u0000${nameKey(option)}`
        const first = seen.get(k)
        if (first !== undefined) r.problem('option', 'duplicate_option', { first })
        else seen.set(k, rec.n)
      }
    }
    if (!r.failed) rows.push({ n: rec.n, group, selection, min, max, option, priceDelta, isDefault })
  }
  return { rows, issues }
}

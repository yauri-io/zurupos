// *Efek pilihan* sheet: what an option does to the recipe (SPEC §7.1, §20.6).
// The shape rules are the API's and the DB check's (recipes/service.ts
// normaliseEffect): tambah = Bahan + Jumlah; hapus = Bahan only; ganti =
// Bahan diganti → Bahan, Jumlah optional (needed when both are the same).
import { blankOr, nameKey, parseName, parseQtyCell, parseWord, isBlank } from './cells.js'
import { readTable, rowReader, type Column } from './table.js'
import type { EffectKind, EfekRow, Issue, RawSheet } from './types.js'

export const EFEK_COLUMNS: Column[] = [
  { key: 'group', header: 'Grup', required: true },
  { key: 'option', header: 'Opsi', required: true },
  { key: 'effect', header: 'Efek', required: true },
  { key: 'ingredient', header: 'Bahan', required: true },
  { key: 'target', header: 'Bahan diganti' },
  { key: 'qty', header: 'Jumlah' },
]

export const EFFECT_WORDS: Record<string, EffectKind> = {
  tambah: 'add',
  add: 'add',
  hapus: 'remove',
  remove: 'remove',
  ganti: 'replace',
  replace: 'replace',
}

// recipes/schemas.ts PutEffectsBody maxItems.
export const MAX_EFFECTS_PER_OPTION = 20

export const parseEfek = (sheet: RawSheet): { rows: EfekRow[]; issues: Issue[] } => {
  const { records, issues } = readTable(sheet, 'efek', EFEK_COLUMNS)
  const rows: EfekRow[] = []
  for (const rec of records) {
    const r = rowReader('efek', EFEK_COLUMNS, rec, issues)
    const group = r.take('group', (c) => parseName(c, 60), '')
    const option = r.take('option', (c) => parseName(c, 60), '')
    const effect = r.take('effect', (c) => parseWord(c, EFFECT_WORDS), null)
    if (effect === null && isBlank(rec.get('effect'))) r.problem('effect', 'required')
    const ingredient = r.take('ingredient', (c) => parseName(c, 80), '')
    const target = r.take(
      'target',
      blankOr((c) => parseName(c, 80)),
      null,
    )
    const qty = r.take('qty', blankOr(parseQtyCell), null)
    if (effect === 'add') {
      if (target !== null) r.problem('target', 'add_has_no_target')
      if (qty === null && isBlank(rec.get('qty'))) r.problem('qty', 'add_needs_qty')
    }
    if (effect === 'remove') {
      if (target !== null) r.problem('target', 'remove_takes_ingredient_only')
      if (!isBlank(rec.get('qty'))) r.problem('qty', 'remove_takes_ingredient_only')
    }
    if (effect === 'replace') {
      if (target === null && isBlank(rec.get('target'))) r.problem('target', 'replace_needs_target')
      if (target !== null && nameKey(target) === nameKey(ingredient) && qty === null) {
        r.problem('qty', 'replace_same_ingredient_needs_qty')
      }
    }
    if (!r.failed && effect !== null) rows.push({ n: rec.n, group, option, effect, ingredient, target, qty })
  }
  return { rows, issues }
}

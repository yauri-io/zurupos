// Workbook → parsed sheets (SPEC §20.6). Sheets are found by name
// (case-insensitive); a sheet that isn't in the file is left alone, and any
// other sheet (Contoh, Petunjuk, the user's own notes) is ignored.
import { parseBahan } from './bahan.js'
import { nameKey } from './cells.js'
import { parseEfek } from './efek.js'
import { parseMenu } from './menu.js'
import { parsePilihan } from './pilihan.js'
import { parseResep } from './resep.js'
import { SHEET_NAMES, type Issue, type ParsedWorkbook, type RawSheet, type SheetKey } from './types.js'

export const parseWorkbook = (sheets: RawSheet[]): { parsed: ParsedWorkbook; issues: Issue[] } => {
  const byKey = (key: SheetKey) => sheets.find((s) => nameKey(s.name) === nameKey(SHEET_NAMES[key])) ?? null
  const issues: Issue[] = []
  const run = <T>(key: SheetKey, parse: (s: RawSheet) => { rows: T[]; issues: Issue[] }): T[] | null => {
    const sheet = byKey(key)
    if (!sheet) return null
    const r = parse(sheet)
    issues.push(...r.issues)
    return r.rows
  }
  const parsed: ParsedWorkbook = {
    bahan: run('bahan', parseBahan),
    menu: run('menu', parseMenu),
    pilihan: run('pilihan', parsePilihan),
    efek: run('efek', parseEfek),
    resep: run('resep', parseResep),
  }
  if (Object.values(parsed).every((v) => v === null)) {
    issues.push({ sheet: null, row: null, column: null, code: 'no_known_sheets' })
  }
  return { parsed, issues }
}

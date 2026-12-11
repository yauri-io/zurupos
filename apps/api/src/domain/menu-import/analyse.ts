// Parse + resolve in one step (SPEC §20.6): what the preview shows and what
// the apply step re-checks. `ok` only when nothing in the file is wrong.
import { parseWorkbook } from './parse.js'
import { resolveImport, type Plan, type SheetSummary } from './resolve.js'
import type { Issue, RawSheet, SheetKey, Snapshot } from './types.js'

export type Analysis = {
  ok: boolean
  plan: Plan
  sheets: SheetSummary[]
  errors: Issue[]
  warnings: Issue[]
}

const order = (i: Issue) => [i.sheet ?? '', i.row ?? 0, i.column ?? ''] as const

const byPosition = (a: Issue, b: Issue) => {
  const [as, ar, ac] = order(a)
  const [bs, br, bc] = order(b)
  return as.localeCompare(bs) || ar - br || ac.localeCompare(bc)
}

export const analyseWorkbook = (raw: RawSheet[], snap: Snapshot): Analysis => {
  const { parsed, issues } = parseWorkbook(raw)
  const resolution = resolveImport(parsed, snap)
  const errors = [...issues, ...resolution.errors].sort(byPosition)
  const sheets = resolution.sheets.map((s) => {
    const mine = errors.filter((e) => e.sheet === s.sheet && e.row !== null)
    // Rows that failed to parse aren't in s.rows; count them too.
    const failedParse = new Set(
      issues.filter((e) => e.sheet === s.sheet && e.row !== null && e.row > 1).map((e) => e.row),
    )
    return {
      ...s,
      rows: s.rows + failedParse.size,
      errors:
        new Set(mine.map((e) => e.row)).size +
        (errors.some((e) => e.sheet === s.sheet && e.row === null) ? 1 : 0),
    }
  })
  return {
    ok: errors.length === 0,
    plan: resolution.plan,
    sheets,
    errors,
    warnings: resolution.warnings.sort(byPosition),
  }
}

export const sheetOrder: SheetKey[] = ['bahan', 'menu', 'pilihan', 'efek', 'resep']

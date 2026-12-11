// A sheet as a table: row 1 holds the headers (matched by name, any order,
// case-insensitive), every later non-empty row is one record. Columns are
// reported by their header name, rows by their spreadsheet row number.
import { nameKey, type Parsed } from './cells.js'
import type { CellValue, Issue, RawSheet, SheetKey } from './types.js'

export type Column = { key: string; header: string; aliases?: string[]; required?: boolean }

export type TableRecord = { n: number; get: (key: string) => CellValue | null }

export type TableResult = { records: TableRecord[]; issues: Issue[] }

export const readTable = (sheet: RawSheet, key: SheetKey, columns: Column[]): TableResult => {
  const issues: Issue[] = []
  if (sheet.tooManyRows) issues.push({ sheet: key, row: null, column: null, code: 'too_many_rows' })
  const [header, ...rest] = sheet.rows
  const index = new Map<string, number>()
  if (header && header.n === 1) {
    header.cells.forEach((cell, i) => {
      if (!cell) return
      const k = nameKey(cell.text)
      const col = columns.find((c) => nameKey(c.header) === k || c.aliases?.some((a) => nameKey(a) === k))
      if (col && !index.has(col.key)) index.set(col.key, i)
    })
  }
  for (const col of columns) {
    if (col.required && !index.has(col.key)) {
      issues.push({ sheet: key, row: 1, column: col.header, code: 'missing_column' })
    }
  }
  if (issues.some((i) => i.code === 'missing_column')) return { records: [], issues }
  const rows = header && header.n === 1 ? rest : sheet.rows
  const records = rows
    .filter((r) => [...index.values()].some((i) => (r.cells[i]?.text.trim() ?? '') !== ''))
    .map((r) => ({
      n: r.n,
      get: (k: string) => {
        const i = index.get(k)
        return i === undefined ? null : (r.cells[i] ?? null)
      },
    }))
  return { records, issues }
}

// Collects one row's problems while its cells are read.
export const rowReader = (key: SheetKey, columns: Column[], record: TableRecord, issues: Issue[]) => {
  const header = (k: string) => columns.find((c) => c.key === k)?.header ?? k
  let failed = false
  return {
    take: <T>(k: string, parse: (cell: CellValue | null) => Parsed<T>, fallback: T): T => {
      const r = parse(record.get(k))
      if (r.ok) return r.value
      failed = true
      issues.push({ sheet: key, row: record.n, column: header(k), code: r.code })
      return fallback
    },
    problem: (k: string | null, code: string, params?: Issue['params']) => {
      failed = true
      issues.push({
        sheet: key,
        row: record.n,
        column: k ? header(k) : null,
        code,
        ...(params ? { params } : {}),
      })
    },
    get failed() {
      return failed
    },
  }
}

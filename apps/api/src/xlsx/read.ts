// Reads the cell values of an .xlsx workbook (SPEC §20.6): every sheet's rows
// as text, numeric cells marked. Formulas are read as their cached values;
// styles, comments, images and everything else in the file are ignored. Only
// the parts needed are unzipped, each with a size cap, so a small upload can't
// unpack into gigabytes.
import { unzipSync, type UnzipFileInfo } from 'fflate'
import { normalizeNumber } from './number.js'
import { attributes, decodeXml, elements, firstElement, textOf } from './xml.js'

export type Cell = { text: string; numeric: boolean }
export type SheetRow = { n: number; cells: (Cell | null)[] }
export type Sheet = { name: string; rows: SheetRow[]; tooManyRows: boolean }

export class WorkbookError extends Error {
  constructor(readonly reason: 'not_xlsx' | 'too_large' | 'no_sheets') {
    super(`workbook: ${reason}`)
  }
}

export type ReadLimits = { maxRows: number; maxColumns: number; maxPartBytes: number; maxTotalBytes: number }

export const DEFAULT_LIMITS: ReadLimits = {
  maxRows: 500,
  maxColumns: 30,
  maxPartBytes: 16 * 1024 * 1024,
  maxTotalBytes: 48 * 1024 * 1024,
}

const decoder = new TextDecoder('utf-8', { fatal: false })

const resolvePart = (target: string) => {
  const path = target.startsWith('/') ? target.slice(1) : `xl/${target}`
  // Normalise "xl/./worksheets/../worksheets/sheet1.xml".
  const parts: string[] = []
  for (const p of path.split('/')) {
    if (p === '..') parts.pop()
    else if (p !== '.' && p !== '') parts.push(p)
  }
  return parts.join('/')
}

const columnIndex = (ref: string): number | null => {
  const letters = /^([A-Z]{1,3})\d*$/i.exec(ref)?.[1]
  if (!letters) return null
  let n = 0
  for (const c of letters.toUpperCase()) n = n * 26 + (c.charCodeAt(0) - 64)
  return n - 1
}

const unzipParts = (data: Uint8Array, wanted: (name: string) => boolean, limits: ReadLimits) => {
  let total = 0
  try {
    return unzipSync(data, {
      filter: (f: UnzipFileInfo) => {
        if (!wanted(f.name)) return false
        total += f.originalSize
        if (f.originalSize > limits.maxPartBytes || total > limits.maxTotalBytes) {
          throw new WorkbookError('too_large')
        }
        return true
      },
    })
  } catch (err) {
    if (err instanceof WorkbookError) throw err
    throw new WorkbookError('not_xlsx')
  }
}

const readCell = (attrs: Map<string, string>, inner: string, shared: string[]): Cell | null => {
  const type = attrs.get('t') ?? 'n'
  if (type === 'inlineStr') {
    const is = firstElement(inner, 'is')
    return { text: is ? textOf(is.inner) : '', numeric: false }
  }
  const v = firstElement(inner, 'v')
  if (!v) return null
  const raw = decodeXml(v.inner)
  switch (type) {
    case 's':
      return { text: shared[Number(raw)] ?? '', numeric: false }
    case 'b':
      return { text: raw === '1' ? 'TRUE' : 'FALSE', numeric: false }
    case 'e':
      // #N/A, #REF! … kept as text so validation reports the cell.
      return { text: raw, numeric: false }
    case 'n': {
      const n = normalizeNumber(raw)
      return n === null ? { text: raw, numeric: false } : { text: n, numeric: true }
    }
    default:
      // str (a formula's text), d (ISO date).
      return { text: raw, numeric: false }
  }
}

const readSheet = (name: string, xml: string, shared: string[], limits: ReadLimits): Sheet => {
  const rows: SheetRow[] = []
  let tooManyRows = false
  const data = firstElement(xml, 'sheetData')
  let next = 1
  for (const row of elements(data?.inner ?? '', 'row')) {
    const n = Number(attributes(row.attrs).get('r') ?? next)
    next = n + 1
    const cells: (Cell | null)[] = []
    let col = 0
    for (const c of elements(row.inner, 'c')) {
      const attrs = attributes(c.attrs)
      const ref = attrs.get('r')
      const index = ref ? columnIndex(ref) : col
      col = (index ?? col) + 1
      if (index === null || index >= limits.maxColumns) continue
      const cell = readCell(attrs, c.inner, shared)
      if (cell === null || cell.text.trim() === '') continue
      cells[index] = cell
    }
    if (cells.length === 0) continue
    // Row 1 is the header; up to maxRows rows of data after it.
    if (n > limits.maxRows + 1) {
      tooManyRows = true
      break
    }
    rows.push({ n, cells: Array.from(cells, (c) => c ?? null) })
  }
  return { name, rows, tooManyRows }
}

export const readWorkbook = (data: Uint8Array, limits: ReadLimits = DEFAULT_LIMITS): Sheet[] => {
  const meta = unzipParts(
    data,
    (n) => n === 'xl/workbook.xml' || n === 'xl/_rels/workbook.xml.rels' || n === 'xl/sharedStrings.xml',
    limits,
  )
  const workbook = meta['xl/workbook.xml']
  const rels = meta['xl/_rels/workbook.xml.rels']
  if (!workbook || !rels) throw new WorkbookError('not_xlsx')
  const targets = new Map<string, string>()
  for (const r of elements(decoder.decode(rels), 'Relationship')) {
    const a = attributes(r.attrs)
    const id = a.get('Id')
    const target = a.get('Target')
    if (id && target) targets.set(id, resolvePart(target))
  }
  const sheets: { name: string; part: string }[] = []
  for (const s of elements(decoder.decode(workbook), 'sheet')) {
    const a = attributes(s.attrs)
    const relId = [...a.entries()].find(([k]) => /^[\w.-]+:id$/.test(k))?.[1]
    const part = relId ? targets.get(relId) : undefined
    const name = a.get('name')
    if (name && part) sheets.push({ name, part })
  }
  if (sheets.length === 0) throw new WorkbookError('no_sheets')
  const sharedXml = meta['xl/sharedStrings.xml']
  const shared = sharedXml ? elements(decoder.decode(sharedXml), 'si').map((si) => textOf(si.inner)) : []
  const wanted = new Set(sheets.map((s) => s.part))
  const parts = unzipParts(data, (n) => wanted.has(n), limits)
  return sheets.map((s) => {
    const part = parts[s.part]
    return part
      ? readSheet(s.name, decoder.decode(part), shared, limits)
      : { name: s.name, rows: [], tooManyRows: false }
  })
}

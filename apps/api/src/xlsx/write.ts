// Writes a plain .xlsx workbook: text and whole-number cells, a bold first
// row, column widths. Text goes in inline strings, so nothing a user types can
// become a formula. Enough for the menu template and export (SPEC §20.6);
// opens in Excel, LibreOffice and Google Sheets.
import { strToU8, zipSync } from 'fflate'

const FIXED_MTIME = new Date('2026-01-01T00:00:00Z')
import { encodeXml } from './xml.js'

// `{ decimal }` writes a decimal string as a number cell without a float.
export type OutCell = string | number | bigint | null | { decimal: string }
export type OutSheet = { name: string; rows: OutCell[][]; widths?: number[]; boldRows?: number[] }

const columnName = (index: number) => {
  let n = index + 1
  let name = ''
  while (n > 0) {
    const r = (n - 1) % 26
    name = String.fromCharCode(65 + r) + name
    n = Math.floor((n - 1) / 26)
  }
  return name
}

const cellXml = (value: OutCell, ref: string, bold: boolean) => {
  if (value === null || value === '') return ''
  const style = bold ? ' s="1"' : ''
  if (typeof value === 'number' || typeof value === 'bigint') {
    return `<c r="${ref}"${style}><v>${value.toString()}</v></c>`
  }
  if (typeof value === 'object') {
    if (!/^-?\d+(\.\d+)?$/.test(value.decimal)) throw new Error(`xlsx: not a decimal: ${value.decimal}`)
    return `<c r="${ref}"${style}><v>${value.decimal}</v></c>`
  }
  const space = /^\s|\s$/.test(value) ? ' xml:space="preserve"' : ''
  return `<c r="${ref}" t="inlineStr"${style}><is><t${space}>${encodeXml(value)}</t></is></c>`
}

const sheetXml = (sheet: OutSheet) => {
  const bold = new Set(sheet.boldRows ?? [0])
  const cols = sheet.widths?.length
    ? `<cols>${sheet.widths
        .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
        .join('')}</cols>`
    : ''
  const rows = sheet.rows
    .map((row, r) => {
      const cells = row.map((v, c) => cellXml(v, `${columnName(c)}${r + 1}`, bold.has(r))).join('')
      return cells ? `<row r="${r + 1}">${cells}</row>` : ''
    })
    .join('')
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `${cols}<sheetData>${rows}</sheetData></worksheet>`
  )
}

const STYLES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font>' +
  '<font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
  '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
  '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
  '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
  '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
  '</styleSheet>'

export const writeWorkbook = (sheets: OutSheet[]): Uint8Array => {
  const files: Record<string, Uint8Array> = {}
  const sheetEntries = sheets.map((s, i) => ({ ...s, id: i + 1 }))
  files['[Content_Types].xml'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      sheetEntries
        .map(
          (s) =>
            `<Override PartName="/xl/worksheets/sheet${s.id}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
        )
        .join('') +
      '</Types>',
  )
  files['_rels/.rels'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>',
  )
  files['xl/workbook.xml'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
      sheetEntries
        .map((s) => `<sheet name="${encodeXml(s.name)}" sheetId="${s.id}" r:id="rId${s.id}"/>`)
        .join('') +
      '</sheets></workbook>',
  )
  files['xl/_rels/workbook.xml.rels'] = strToU8(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      sheetEntries
        .map(
          (s) =>
            `<Relationship Id="rId${s.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${s.id}.xml"/>`,
        )
        .join('') +
      `<Relationship Id="rId${sheetEntries.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
      '</Relationships>',
  )
  files['xl/styles.xml'] = strToU8(STYLES)
  for (const s of sheetEntries) files[`xl/worksheets/sheet${s.id}.xml`] = strToU8(sheetXml(s))
  // A fixed timestamp: the same sheets always give the same bytes.
  return zipSync(files, { level: 6, mtime: FIXED_MTIME })
}

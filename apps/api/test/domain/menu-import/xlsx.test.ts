// The .xlsx reader and writer (SPEC §20.6): round trip, shared strings and
// formulas as other spreadsheet apps write them, row and size limits.
import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { parseWorkbook } from '../../../src/domain/menu-import/parse.js'
import { demoSheets, templateSheets } from '../../../src/domain/menu-import/template.js'
import { DEFAULT_LIMITS, readWorkbook, WorkbookError } from '../../../src/xlsx/read.js'
import { writeWorkbook } from '../../../src/xlsx/write.js'

const book = (parts: Record<string, string>) =>
  zipSync(Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, strToU8(v)])))

const WB = (sheets: string) =>
  `<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets}</sheets></workbook>`
const RELS = (n: number) =>
  `<Relationships>${Array.from({ length: n }, (_, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`

describe('write → read', () => {
  it('keeps text, whole numbers, decimals and names with markup characters', () => {
    const data = writeWorkbook([
      {
        name: 'Menu & <Harga>',
        rows: [
          ['Nama', 'Harga', 'Jumlah'],
          ['Kopi "Susu" & Aren', 25000n, { decimal: '0.125' }],
          [' spasi ', null, 3],
        ],
      },
    ])
    const [s] = readWorkbook(data)
    expect(s?.name).toBe('Menu & <Harga>')
    expect(s?.rows.map((r) => [r.n, r.cells.map((c) => c && [c.text, c.numeric])])).toEqual([
      [
        1,
        [
          ['Nama', false],
          ['Harga', false],
          ['Jumlah', false],
        ],
      ],
      [
        2,
        [
          ['Kopi "Susu" & Aren', false],
          ['25000', true],
          ['0.125', true],
        ],
      ],
      [3, [[' spasi ', false], null, ['3', true]]],
    ])
  })

  it('the filled-in Kopi Demo template parses without a problem', () => {
    const { issues, parsed } = parseWorkbook(readWorkbook(writeWorkbook(demoSheets())))
    expect(issues).toEqual([])
    expect(parsed.bahan).toHaveLength(8)
    expect(parsed.efek).toHaveLength(5)
  })

  it('the empty template has every sheet, and Petunjuk and Contoh are ignored', () => {
    const sheets = readWorkbook(writeWorkbook(templateSheets()))
    expect(sheets.map((s) => s.name)).toEqual([
      'Petunjuk',
      'Bahan',
      'Menu',
      'Pilihan',
      'Efek pilihan',
      'Resep',
      'Contoh',
    ])
    const { issues, parsed } = parseWorkbook(sheets)
    expect(issues).toEqual([])
    expect(Object.values(parsed).map((rows) => rows?.length)).toEqual([0, 0, 0, 0, 0])
  })
})

describe('files from other apps', () => {
  it('reads shared strings (rich text, phonetic hints left out), formula results and booleans', () => {
    const data = book({
      'xl/workbook.xml': WB('<sheet name="Menu" sheetId="1" r:id="rId1"/>'),
      'xl/_rels/workbook.xml.rels': RELS(1),
      'xl/sharedStrings.xml':
        '<sst><si><t>Kopi</t></si><si><r><t>Kopi </t></r><r><rPr><b/></rPr><t>Susu</t></r><rPh><t>x</t></rPh></si></sst>',
      'xl/worksheets/sheet1.xml':
        '<worksheet><sheetData>' +
        '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row>' +
        '<row r="2"><c r="A2"><f>10*2.5</f><v>25.000000000000004</v></c><c r="B2" t="b"><v>1</v></c>' +
        '<c r="C2" t="str"><f>A1&amp;"!"</f><v>Kopi!</v></c><c r="D2" t="inlineStr"><is><t>inline</t></is></c></row>' +
        '</sheetData></worksheet>',
    })
    const [s] = readWorkbook(data)
    expect(s?.rows.map((r) => r.cells.map((c) => c?.text ?? null))).toEqual([
      ['Kopi', null, 'Kopi Susu'],
      ['25', 'TRUE', 'Kopi!', 'inline'],
    ])
  })

  it('stops after the row limit and says so', () => {
    const rows = Array.from(
      { length: 6 },
      (_, i) => `<row r="${i + 1}"><c r="A${i + 1}"><v>${i}</v></c></row>`,
    ).join('')
    const data = book({
      'xl/workbook.xml': WB('<sheet name="Resep" sheetId="1" r:id="rId1"/>'),
      'xl/_rels/workbook.xml.rels': RELS(1),
      'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${rows}</sheetData></worksheet>`,
    })
    const [s] = readWorkbook(data, { ...DEFAULT_LIMITS, maxRows: 3 })
    expect(s?.tooManyRows).toBe(true)
    expect(s?.rows).toHaveLength(4)
  })

  it('refuses a part that unpacks past the cap, and files that are not workbooks', () => {
    const big = book({
      'xl/workbook.xml': WB('<sheet name="Bahan" sheetId="1" r:id="rId1"/>'),
      'xl/_rels/workbook.xml.rels': RELS(1),
      'xl/worksheets/sheet1.xml': `<worksheet><sheetData>${' '.repeat(2_000_000)}</sheetData></worksheet>`,
    })
    expect(big.length).toBeLessThan(20_000)
    expect(() => readWorkbook(big, { ...DEFAULT_LIMITS, maxPartBytes: 1_000_000 })).toThrow(WorkbookError)
    expect(() => readWorkbook(strToU8('nama,harga\nkopi,25000'))).toThrow(new WorkbookError('not_xlsx'))
    expect(() => readWorkbook(book({ 'word/document.xml': '<w/>' }))).toThrow(new WorkbookError('not_xlsx'))
  })
})

describe('the writer', () => {
  it('gives the same bytes for the same sheets', () => {
    expect(
      Buffer.from(writeWorkbook(templateSheets())).equals(Buffer.from(writeWorkbook(templateSheets()))),
    ).toBe(true)
  })
})

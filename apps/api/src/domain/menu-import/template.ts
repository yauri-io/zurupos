// The workbook the user downloads (SPEC §20.6): the five sheets with Bahasa
// headers, a *Contoh* sheet with Kopi Demo rows and a *Petunjuk* sheet. The
// export is the same five sheets filled from the shop, so a menu can go out to
// a spreadsheet and come back. Pure: rows only; xlsx/write.ts makes the file.
import { BAHAN_COLUMNS } from './bahan.js'
import { EFEK_COLUMNS } from './efek.js'
import { MENU_COLUMNS } from './menu.js'
import { PILIHAN_COLUMNS } from './pilihan.js'
import { RESEP_COLUMNS } from './resep.js'
import type { Column } from './table.js'
import { SHEET_NAMES, type EffectKind, type SheetKey, type Snapshot } from './types.js'

export type Cell = string | bigint | { decimal: string } | null
export type TemplateSheet = { name: string; rows: Cell[][]; widths: number[]; boldRows?: number[] }

const COLUMNS: Record<SheetKey, Column[]> = {
  bahan: BAHAN_COLUMNS,
  menu: MENU_COLUMNS,
  pilihan: PILIHAN_COLUMNS,
  efek: EFEK_COLUMNS,
  resep: RESEP_COLUMNS,
}
const WIDTHS: Record<SheetKey, number[]> = {
  bahan: [28, 10, 15, 18, 14, 14, 18],
  menu: [18, 30, 12, 12, 40],
  pilihan: [20, 10, 8, 8, 22, 16, 10],
  efek: [20, 22, 10, 26, 26, 10],
  resep: [30, 28, 10],
}
const ORDER: SheetKey[] = ['bahan', 'menu', 'pilihan', 'efek', 'resep']

const header = (key: SheetKey): Cell[] => COLUMNS[key].map((c) => c.header)
const qty = (value: string): Cell => ({ decimal: value })

const SELECTION_WORD = { single: 'satu', multiple: 'banyak' } as const
const EFFECT_WORD: Record<EffectKind, string> = { add: 'tambah', remove: 'hapus', replace: 'ganti' }

// Kopi Demo, the SPEC §7.1 menu: what the *Contoh* sheet shows and what a
// filled-in template looks like.
export const KOPI_DEMO: Record<SheetKey, Cell[][]> = {
  bahan: [
    ['Biji Kopi', 'g', qty('1000'), 'Bag 1 kg', qty('1000'), qty('5000'), 1_250_000n],
    ['Susu Segar', 'ml', qty('3000'), 'Karton 1 L', qty('1000'), qty('10000'), 220_000n],
    ['Susu Oat', 'ml', qty('2000'), 'Karton 1 L', qty('1000'), qty('6000'), 270_000n],
    ['Gula Aren', 'ml', qty('1000'), 'Botol 1 L', qty('1000'), qty('3000'), 90_000n],
    ['Cup 12oz', 'pcs', qty('50'), 'Slop 50', qty('50'), qty('200'), 120_000n],
    ['Cup 16oz', 'pcs', qty('50'), 'Slop 50', qty('50'), qty('200'), 140_000n],
    ['Tutup', 'pcs', qty('50'), 'Slop 100', qty('100'), qty('400'), 80_000n],
    ['Croissant', 'pcs', qty('5'), null, null, qty('20'), 180_000n],
  ],
  menu: [
    ['Kopi', 'Kopi Susu Gula Aren', 25_000n, 'amber', 'Ukuran, Gula, Susu, Tambahan'],
    ['Makanan', 'Croissant', 22_000n, 'orange', null],
  ],
  pilihan: [
    ['Ukuran', 'satu', qty('1'), qty('1'), 'Regular', 0n, 'ya'],
    ['Ukuran', 'satu', qty('1'), qty('1'), 'Large', 5_000n, null],
    ['Gula', 'satu', qty('1'), qty('1'), 'Normal', 0n, 'ya'],
    ['Gula', 'satu', qty('1'), qty('1'), 'Less sugar', 0n, null],
    ['Susu', 'satu', qty('1'), qty('1'), 'Susu segar', 0n, 'ya'],
    ['Susu', 'satu', qty('1'), qty('1'), 'Oat milk', 6_000n, null],
    ['Tambahan', 'banyak', qty('0'), qty('3'), 'Extra shot', 5_000n, null],
  ],
  efek: [
    ['Ukuran', 'Large', 'ganti', 'Cup 16oz', 'Cup 12oz', null],
    ['Ukuran', 'Large', 'tambah', 'Susu Segar', null, qty('50')],
    ['Gula', 'Less sugar', 'ganti', 'Gula Aren', 'Gula Aren', qty('10')],
    ['Susu', 'Oat milk', 'ganti', 'Susu Oat', 'Susu Segar', null],
    ['Tambahan', 'Extra shot', 'tambah', 'Biji Kopi', null, qty('18')],
  ],
  resep: [
    ['Kopi Susu Gula Aren', 'Biji Kopi', qty('18')],
    ['Kopi Susu Gula Aren', 'Susu Segar', qty('150')],
    ['Kopi Susu Gula Aren', 'Gula Aren', qty('20')],
    ['Kopi Susu Gula Aren', 'Cup 12oz', qty('1')],
    ['Kopi Susu Gula Aren', 'Tutup', qty('1')],
    ['Croissant', 'Croissant', qty('1')],
  ],
}

const sheet = (key: SheetKey, rows: Cell[][]): TemplateSheet => ({
  name: SHEET_NAMES[key],
  rows: [header(key), ...rows],
  widths: WIDTHS[key],
})

const PETUNJUK: string[] = [
  'Cara mengisi template menu ZuruPOS',
  '',
  '1. Isi sheet Bahan, Menu, Pilihan, Efek pilihan dan Resep. Baris pertama tiap sheet adalah judul kolom: jangan diubah.',
  '2. Sheet yang tidak dipakai boleh dikosongkan atau dihapus. Sheet Contoh dan Petunjuk diabaikan saat impor.',
  '3. Nama dicocokkan tanpa membedakan huruf besar/kecil. Nama yang sudah ada di kedai diperbarui; nama baru dibuat. Tidak ada yang dihapus.',
  '4. Harga dalam rupiah tanpa desimal: 25000 atau Rp 25.000.',
  '5. Jumlah bahan dalam satuan bahannya (g, ml atau pcs), paling banyak 3 angka di belakang koma.',
  '6. Menu yang ada di sheet Resep: resepnya diganti dengan baris di file. Menu lain tidak berubah. Begitu juga efek tiap opsi di Efek pilihan, dan daftar Pilihan tiap menu di sheet Menu.',
  '7. Pilihan: satu baris per opsi. Jenis "satu" (pilih satu) atau "banyak". Default diisi "ya" untuk opsi yang terpilih otomatis.',
  '8. Efek pilihan: "tambah" (Bahan + Jumlah), "hapus" (Bahan saja), "ganti" (Bahan diganti → Bahan, Jumlah boleh kosong).',
  '9. Stok masuk dan Harga beli total (opsional) mencatat stok masuk. Mengimpor file yang sama dua kali menambah stok dua kali.',
  '10. Unggah file di dasbor (Menu → Impor menu), periksa pratinjau, lalu terapkan. Jika ada satu baris salah, tidak ada yang disimpan.',
]

const contoh = (): TemplateSheet => {
  const rows: Cell[][] = []
  const bold: number[] = []
  for (const key of ORDER) {
    bold.push(rows.length)
    rows.push([SHEET_NAMES[key].toUpperCase()])
    bold.push(rows.length)
    rows.push(header(key))
    rows.push(...KOPI_DEMO[key])
    rows.push([])
  }
  return { name: 'Contoh', rows, widths: [28, 28, 12, 26, 26, 16, 18], boldRows: bold }
}

export const templateSheets = (): TemplateSheet[] => [
  { name: 'Petunjuk', rows: PETUNJUK.map((line) => [line]), widths: [120], boldRows: [0] },
  ...ORDER.map((key) => sheet(key, [])),
  contoh(),
]

// The Kopi Demo rows in the five real sheets: a template filled in.
export const demoSheets = (): TemplateSheet[] => ORDER.map((key) => sheet(key, KOPI_DEMO[key]))

// The shop's live menu in the same sheets. Stock-in columns stay empty.
export const exportSheets = (snap: Snapshot): TemplateSheet[] => {
  const ingName = new Map(snap.ingredients.map((i) => [i.id, i.name]))
  const live = <T extends { archived: boolean }>(rows: T[]) => rows.filter((r) => !r.archived)
  const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name, 'id')
  const categories = live(snap.categories).sort((a, b) => a.sort - b.sort || byName(a, b))
  const catOrder = new Map(categories.map((c, i) => [c.id, i]))
  const catName = new Map(categories.map((c) => [c.id, c.name]))
  const groups = live(snap.groups).sort((a, b) => a.sort - b.sort || byName(a, b))
  const groupName = new Map(groups.map((g) => [g.id, g.name]))
  const items = live(snap.items)
    .filter((i) => catName.has(i.category_id))
    .sort(
      (a, b) =>
        (catOrder.get(a.category_id) ?? 0) - (catOrder.get(b.category_id) ?? 0) ||
        a.sort - b.sort ||
        byName(a, b),
    )
  const bahan = live(snap.ingredients)
    .sort(byName)
    .map((i): Cell[] => [
      i.name,
      i.base_unit,
      qty(i.low_stock_threshold),
      i.purchase_unit_name,
      i.purchase_unit_size === null ? null : qty(i.purchase_unit_size),
    ])
  const menu = items.map((i): Cell[] => [
    catName.get(i.category_id) ?? '',
    i.name,
    i.price,
    i.color,
    i.group_ids
      .map((g) => groupName.get(g))
      .filter((n): n is string => n !== undefined)
      .join(', ') || null,
  ])
  const pilihan: Cell[][] = []
  const efek: Cell[][] = []
  for (const g of groups) {
    const options = live(g.options).sort((a, b) => a.sort - b.sort || byName(a, b))
    for (const o of options) {
      pilihan.push([
        g.name,
        SELECTION_WORD[g.selection],
        qty(String(g.min_select)),
        qty(String(g.max_select)),
        o.name,
        o.price_delta,
        o.is_default ? 'ya' : null,
      ])
      for (const e of snap.effects.get(o.id) ?? []) {
        efek.push([
          g.name,
          o.name,
          EFFECT_WORD[e.effect],
          ingName.get(e.ingredient_id) ?? '',
          e.target_ingredient_id === null ? null : (ingName.get(e.target_ingredient_id) ?? ''),
          e.qty === null ? null : qty(e.qty),
        ])
      }
    }
  }
  const resep = items.flatMap((i) =>
    (snap.recipes.get(i.id) ?? []).map((l): Cell[] => [
      i.name,
      ingName.get(l.ingredient_id) ?? '',
      qty(l.qty),
    ]),
  )
  return [
    sheet('bahan', bahan),
    sheet('menu', menu),
    sheet('pilihan', pilihan),
    sheet('efek', efek),
    sheet('resep', resep),
  ]
}

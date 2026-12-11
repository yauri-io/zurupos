// Builds raw sheets and snapshots for the menu-import unit tests. Numbers are
// numeric cells (as a spreadsheet stores them), strings are text cells.
import type { RawSheet } from '../../../src/domain/menu-import/types.js'

export type In = string | number | null

export const cell = (v: In) =>
  v === null ? null : typeof v === 'number' ? { text: String(v), numeric: true } : { text: v, numeric: false }

// rows[0] is the header row (row 1).
export const sheet = (name: string, rows: In[][]): RawSheet => ({
  name,
  rows: rows.map((cells, i) => ({ n: i + 1, cells: cells.map(cell) })),
  tooManyRows: false,
})

export const BAHAN = [
  'Nama',
  'Satuan',
  'Batas menipis',
  'Kemasan beli',
  'Isi kemasan',
  'Stok masuk',
  'Harga beli total',
]
export const MENU = ['Kategori', 'Nama', 'Harga', 'Warna', 'Pilihan']
export const PILIHAN = ['Grup', 'Jenis', 'Min', 'Maks', 'Opsi', 'Tambahan harga', 'Default']
export const EFEK = ['Grup', 'Opsi', 'Efek', 'Bahan', 'Bahan diganti', 'Jumlah']
export const RESEP = ['Menu', 'Bahan', 'Jumlah']

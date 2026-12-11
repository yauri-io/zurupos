// One describe per sheet (SPEC §20.6): headers, required cells, row rules and
// every effect shape.
import { describe, expect, it } from 'vitest'
import { parseBahan } from '../../../src/domain/menu-import/bahan.js'
import { parseEfek } from '../../../src/domain/menu-import/efek.js'
import { parseMenu } from '../../../src/domain/menu-import/menu.js'
import { parsePilihan } from '../../../src/domain/menu-import/pilihan.js'
import { parseResep } from '../../../src/domain/menu-import/resep.js'
import { BAHAN, EFEK, MENU, PILIHAN, RESEP, sheet } from './helpers.js'

const codes = (issues: { row: number | null; column: string | null; code: string }[]) =>
  issues.map((i) => [i.row, i.column, i.code])

describe('Bahan', () => {
  it('reads a full row, units in any case, stock-in with its cost', () => {
    const r = parseBahan(
      sheet('Bahan', [BAHAN, ['Biji Kopi', 'Gram', 1000, 'Bag 1 kg', 1000, 5000, 'Rp 1.250.000']]),
    )
    expect(r.issues).toEqual([])
    expect(r.rows).toEqual([
      {
        n: 2,
        name: 'Biji Kopi',
        unit: 'g',
        threshold: '1000',
        purchaseName: 'Bag 1 kg',
        purchaseSize: '1000',
        stockIn: { qty: '5000', totalCost: 1250000n },
      },
    ])
  })

  it('headers in any order; blank rows skipped; optional columns may be missing', () => {
    const r = parseBahan(sheet('Bahan', [['satuan', 'NAMA'], ['ml', 'Susu'], [], ['pcs', 'Cup']]))
    expect(r.issues).toEqual([])
    expect(r.rows.map((x) => [x.n, x.name, x.unit, x.threshold, x.stockIn])).toEqual([
      [2, 'Susu', 'ml', null, null],
      [4, 'Cup', 'pcs', null, null],
    ])
  })

  it('a missing required column stops the sheet', () => {
    const r = parseBahan(sheet('Bahan', [['Nama'], ['Susu']]))
    expect(codes(r.issues)).toEqual([[1, 'Satuan', 'missing_column']])
    expect(r.rows).toEqual([])
  })

  it('row errors: unit, purchase pair, stock without cost and the reverse, duplicates', () => {
    const r = parseBahan(
      sheet('Bahan', [
        BAHAN,
        ['Susu', 'liter'],
        ['Gula', 'ml', null, 'Botol', null],
        ['Kopi', 'g', null, null, null, 1000],
        ['Teh', 'g', null, null, null, null, 50000],
        ['teh ', 'g'],
        ['', 'g'],
      ]),
    )
    expect(codes(r.issues)).toEqual([
      [2, 'Satuan', 'word_invalid'],
      [3, 'Isi kemasan', 'purchase_unit_pair'],
      [4, 'Harga beli total', 'cost_needed_with_stock'],
      [5, 'Stok masuk', 'stock_needed_with_cost'],
      [6, 'Nama', 'duplicate_name'],
      [7, 'Nama', 'required'],
    ])
    expect(r.rows).toEqual([])
  })
})

describe('Menu', () => {
  it('reads price formats, colour in Bahasa, groups in order', () => {
    const r = parseMenu(
      sheet('Menu', [
        MENU,
        ['Kopi', 'Kopi Susu', 'Rp 25.000', 'Cokelat', 'Ukuran, Gula'],
        ['Makanan', 'Roti', 18000],
      ]),
    )
    expect(r.issues).toEqual([])
    expect(r.rows).toEqual([
      {
        n: 2,
        category: 'Kopi',
        name: 'Kopi Susu',
        price: 25000n,
        color: 'brown',
        groups: ['Ukuran', 'Gula'],
      },
      { n: 3, category: 'Makanan', name: 'Roti', price: 18000n, color: null, groups: [] },
    ])
  })

  it('rejects decimal and negative prices, unknown colours, a group twice, duplicate items', () => {
    const r = parseMenu(
      sheet('Menu', [
        MENU,
        ['Kopi', 'A', '25000.5'],
        ['Kopi', 'B', -1],
        ['Kopi', 'C', 1000, 'emas'],
        ['Kopi', 'D', 1000, null, 'Ukuran, ukuran'],
        ['Kopi', 'd', 1000],
      ]),
    )
    expect(codes(r.issues)).toEqual([
      [2, 'Harga', 'money_not_whole'],
      [3, 'Harga', 'money_negative'],
      [4, 'Warna', 'word_invalid'],
      [5, 'Pilihan', 'duplicate_group'],
      [6, 'Nama', 'duplicate_name'],
    ])
  })
})

describe('Pilihan', () => {
  it('one row per option; group facts on any row', () => {
    const r = parsePilihan(
      sheet('Pilihan', [
        PILIHAN,
        ['Ukuran', 'satu', 1, 1, 'Regular', 0, 'ya'],
        ['Ukuran', null, null, null, 'Large', 'Rp 5.000'],
        ['Tambahan', 'banyak', 0, 3, 'Extra shot', 5000],
      ]),
    )
    expect(r.issues).toEqual([])
    expect(
      r.rows.map((x) => [x.group, x.selection, x.min, x.max, x.option, x.priceDelta, x.isDefault]),
    ).toEqual([
      ['Ukuran', 'single', 1, 1, 'Regular', 0n, true],
      ['Ukuran', null, null, null, 'Large', 5000n, false],
      ['Tambahan', 'multiple', 0, 3, 'Extra shot', 5000n, false],
    ])
  })

  it('facts that disagree within a group, a repeated option, a bad kind', () => {
    const r = parsePilihan(
      sheet('Pilihan', [
        PILIHAN,
        ['Ukuran', 'satu', 1, 1, 'Regular'],
        ['ukuran', 'banyak', 0, 1, 'Large'],
        ['Ukuran', null, null, null, 'regular'],
        ['Gula', 'dua', null, null, 'Normal'],
      ]),
    )
    expect(codes(r.issues)).toEqual([
      [3, 'Jenis', 'group_fields_differ'],
      [3, 'Min', 'group_fields_differ'],
      [4, 'Opsi', 'duplicate_option'],
      [5, 'Jenis', 'word_invalid'],
    ])
  })
})

describe('Efek pilihan', () => {
  it('every effect shape that is allowed', () => {
    const r = parseEfek(
      sheet('Efek pilihan', [
        EFEK,
        ['Ukuran', 'Large', 'tambah', 'Susu Segar', null, 50],
        ['Susu', 'Tanpa susu', 'hapus', 'Susu Segar'],
        ['Susu', 'Oat', 'ganti', 'Susu Oat', 'Susu Segar'],
        ['Gula', 'Less', 'ganti', 'Gula Aren', 'Gula Aren', 10],
        ['Ukuran', 'Large', 'ganti', 'Cup 16oz', 'Cup 12oz', 1],
      ]),
    )
    expect(r.issues).toEqual([])
    expect(r.rows.map((x) => [x.effect, x.ingredient, x.target, x.qty])).toEqual([
      ['add', 'Susu Segar', null, '50'],
      ['remove', 'Susu Segar', null, null],
      ['replace', 'Susu Oat', 'Susu Segar', null],
      ['replace', 'Gula Aren', 'Gula Aren', '10'],
      ['replace', 'Cup 16oz', 'Cup 12oz', '1'],
    ])
  })

  it('every effect shape that is not', () => {
    const r = parseEfek(
      sheet('Efek pilihan', [
        EFEK,
        ['G', 'O', 'tambah', 'Susu'],
        ['G', 'O', 'tambah', 'Susu', 'Oat', 50],
        ['G', 'O', 'hapus', 'Susu', 'Oat'],
        ['G', 'O', 'hapus', 'Susu', null, 5],
        ['G', 'O', 'ganti', 'Susu'],
        ['G', 'O', 'ganti', 'Aren', 'aren'],
        ['G', 'O', 'kali', 'Susu'],
        ['G', 'O', 'tambah', 'Susu', null, 0],
      ]),
    )
    expect(codes(r.issues)).toEqual([
      [2, 'Jumlah', 'add_needs_qty'],
      [3, 'Bahan diganti', 'add_has_no_target'],
      [4, 'Bahan diganti', 'remove_takes_ingredient_only'],
      [5, 'Jumlah', 'remove_takes_ingredient_only'],
      [6, 'Bahan diganti', 'replace_needs_target'],
      [7, 'Jumlah', 'replace_same_ingredient_needs_qty'],
      [8, 'Efek', 'word_invalid'],
      [9, 'Jumlah', 'qty_not_positive'],
    ])
    expect(r.rows).toEqual([])
  })
})

describe('Resep', () => {
  it('lines with quantities in the ingredient unit; the same ingredient twice is an error', () => {
    const r = parseResep(
      sheet('Resep', [
        RESEP,
        ['Kopi Susu', 'Biji Kopi', 18],
        ['Kopi Susu', 'Susu', '150,5'],
        ['kopi susu', 'biji kopi', 20],
        ['Roti', 'Tepung', '0.0001'],
      ]),
    )
    expect(codes(r.issues)).toEqual([
      [4, 'Bahan', 'duplicate_ingredient'],
      [5, 'Jumlah', 'qty_too_many_decimals'],
    ])
    expect(r.rows.map((x) => [x.item, x.ingredient, x.qty])).toEqual([
      ['Kopi Susu', 'Biji Kopi', '18'],
      ['Kopi Susu', 'Susu', '150.5'],
    ])
  })
})

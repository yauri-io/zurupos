// D-097: the menu as Markdown for AI agents, at /<slug>.md.
import { describe, expect, it } from 'vitest'
import { mdText, menuMarkdown } from '../src/markdown'
import { sampleMenu } from './fixtures'

const url = 'https://menu.zurupos.com/kopi-demo'

describe('menuMarkdown', () => {
  it('has the page content in page order, in Indonesian', () => {
    const md = menuMarkdown(sampleMenu(), url, 'id')
    const markers = [
      '# Kopi Demo — Menu dan harga',
      'Kopi susu gula aren di tengah Braga.',
      '- Alamat: Jl. Braga No. 12, Bandung',
      '- Buka peta: <https://maps.app.goo.gl/abc>',
      '- WhatsApp: <https://wa.me/6281234567890>',
      '- Instagram: <https://www.instagram.com/kopi.demo/>',
      `- Halaman menu: <${url}>`,
      '## Jam buka',
      '- Senin: 07.00–22.00',
      '- Selasa: Tutup',
      '- Jumat: 18.00–01.00',
      '## Rekomendasi',
      '## Kopi',
      '- Kopi Susu Gula Aren: Rp 25.000 (Rekomendasi)',
      '- Latte: Rp 28.000\n  - Ukuran: Regular, Large (+Rp 5.000)\n  - Susu: Oat \\<milk\\> (+Rp 6.000)',
      '- Mocha: Rp 30.000 (Habis)',
      '## Makanan',
      'Harga belum termasuk PB1 dan biaya layanan.',
      'Harga dalam rupiah (IDR).',
      'pemesanan dan pembayaran tidak bisa dilakukan di sini',
    ]
    const at = markers.map((m) => md.indexOf(m))
    expect(
      at.every((p) => p >= 0),
      String(at),
    ).toBe(true)
    expect([...at].sort((a, b) => a - b)).toEqual(at)
    // The Rekomendasi list has no badge of its own.
    const rec = md.slice(md.indexOf('## Rekomendasi'), md.indexOf('## Kopi'))
    expect(rec).toContain('- Croissant: Rp 22.000\n')
  })

  it('English, and missing parts left out', () => {
    const menu = sampleMenu()
    Object.assign(menu.shop, {
      description: null,
      address: null,
      maps_url: null,
      whatsapp: null,
      instagram: null,
      hours: [],
      price_note: null,
    })
    const md = menuMarkdown(menu, url, 'en')
    expect(md).toContain('# Kopi Demo — Menu and prices')
    expect(md).toContain('- Mocha: Rp 30.000 (Sold out)')
    expect(md).not.toMatch(/Address|Opening hours|WhatsApp|Prices exclude/)
    expect(md).toContain("can't take orders or payments")
  })

  it('escapes owner-typed text so it stays text', () => {
    expect(mdText('Es *Kopi* [promo](https://x) <b>')).toBe('Es \\*Kopi\\* \\[promo\\](https://x) \\<b\\>')
    expect(mdText('# Judul\nbaru')).toBe('\\# Judul baru')
    expect(mdText('1. Teh')).toBe('1\\. Teh')
    const menu = sampleMenu()
    menu.shop.name = 'Kopi <script>'
    expect(menuMarkdown(menu, url, 'id')).not.toContain('<script>')
  })
})

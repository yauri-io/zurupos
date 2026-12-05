// The page renders every template with no photos, some and all (SPEC §12.7),
// in the fixed order (D-078), and leaves out missing parts.
import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it } from 'vitest'
import MenuPage from '../src/components/MenuPage.vue'
import type { Locale } from '../src/i18n'
import type { PublicMenu } from '../src/types'
import { MONDAY_10_WIB, sampleMenu } from './fixtures'

const render = (menu: PublicMenu, locale: Locale = 'id', preview = false) =>
  renderToString(
    createSSRApp({
      render: () =>
        h(MenuPage, { menu, locale, landingUrl: 'https://zurupos.com', now: MONDAY_10_WIB, preview }),
    }),
  )

const order = (html: string, markers: string[]) => markers.map((m) => html.indexOf(m))

describe('MenuPage', () => {
  for (const template of ['foto', 'papan', 'hangat'] as const) {
    for (const photos of [false, true]) {
      it(`${template}, ${photos ? 'all photos' : 'no photos'}: content and fixed order`, async () => {
        const html = await render(sampleMenu({ template, photos }))
        expect(html).toContain(`zm--${template}`)
        const positions = order(html, [
          'Kopi Demo</h1>',
          'Hari ini 07.00–22.00',
          'Jl. Braga No. 12',
          'Buka peta',
          '>Rekomendasi</h2>',
          'zm-tabs',
          '>Kopi</h2>',
          '>Makanan</h2>',
          'Harga belum termasuk PB1 dan biaya layanan.',
          'Menu oleh ZuruPOS',
        ])
        expect(
          positions.every((p) => p >= 0),
          String(positions),
        ).toBe(true)
        expect([...positions].sort((a, b) => a - b)).toEqual(positions)
        expect(html).toContain('Rp 25.000')
        expect(html).toContain('>Habis<')
        expect(html).toContain('https://wa.me/6281234567890')
        expect(html).toContain('https://www.instagram.com/kopi.demo/')
        expect(html.includes('.webp')).toBe(photos)
        expect(html.includes('zm-cover')).toBe(photos)
        expect(html.includes('>Galeri</h2>')).toBe(photos)
        if (photos) expect(html.indexOf('zm-cover')).toBeLessThan(html.indexOf('Kopi Demo</h1>'))
      })
    }
  }

  it('contact links are icons named by aria-label, in both languages', async () => {
    for (const [locale, names] of [
      ['id', ['Buka peta', 'WhatsApp', 'Instagram']],
      ['en', ['Open map', 'WhatsApp', 'Instagram']],
    ] as const) {
      const html = await render(sampleMenu(), locale)
      const links = html.match(/<a[^>]*class="zm-button[^"]*"[^>]*>[\s\S]*?<\/a>/g) ?? []
      expect(links.length).toBe(3)
      links.forEach((link, i) => {
        expect(link).toContain(`aria-label="${names[i]}"`)
        expect(link).toContain('<svg class="zm-icon"')
        expect(link).toContain('aria-hidden="true"')
        // No visible text beside the icon.
        expect(link.replace(/<[^>]+>/g, '').trim()).toBe('')
      })
      // Brand icons keep their own colours: Google Maps pin, WhatsApp green, Instagram gradient.
      expect(links[0]).toContain('fill="#34a853"')
      expect(links[1]).toContain('fill="#25d366"')
      expect(links[2]).toContain('clip-path="url(#zm-ig-glyph)"')
      expect(links[2]).toContain('href="data:image/jpeg;base64,')
    }
  })

  it('some photos: items without one get no photo slot', async () => {
    const menu = sampleMenu({ template: 'foto', photos: true })
    const latte = menu.categories[0]?.items[1]
    if (latte) latte.photo = null
    const html = await render(menu)
    expect(html.match(/class="zm-item-photo"/g)?.length).toBe(5) // 4 items + 2 recommended − Latte
  })

  it('leaves out every missing part', async () => {
    const menu = sampleMenu()
    Object.assign(menu.shop, {
      description: null,
      address: null,
      whatsapp: null,
      instagram: null,
      maps_url: null,
      hours: [],
      price_note: null,
    })
    menu.recommended = []
    const html = await render(menu)
    for (const gone of [
      'zm-desc',
      'zm-hours',
      'zm-contact',
      'zm-rec',
      'zm-note',
      'zm-gallery',
      'zm-cover',
      'zm-logo',
    ]) {
      expect(html, gone).not.toContain(`class="${gone}`)
    }
    expect(html).toContain('Menu oleh ZuruPOS')
  })

  it('one category needs no tabs; only the price parts that apply', async () => {
    const menu = sampleMenu()
    menu.categories = menu.categories.slice(0, 1)
    menu.shop.price_note = { tax_name: null, service_charge: true }
    const html = await render(menu)
    expect(html).not.toContain('zm-tabs')
    expect(html).toContain('Harga belum termasuk biaya layanan.')
  })

  it('English', async () => {
    const html = await render(sampleMenu(), 'en')
    expect(html).toContain('Today 07:00–22:00')
    expect(html).toContain('Sold out')
    expect(html).toContain('Prices exclude PB1 and service charge.')
  })

  it('the accent colours are set as tokens on the root', async () => {
    const menu = sampleMenu()
    menu.shop.accent_color = '#fff9c4'
    const html = await render(menu)
    expect(html).toContain('--zm-accent:#fff9c4')
    expect(html).toContain('--zm-on-accent:#111111')
    expect(html).not.toContain('--zm-accent-text:#fff9c4')
  })

  it('page colours (D-096): a dark background gets light text and a dark colour scheme', async () => {
    const menu = sampleMenu({ template: 'foto' })
    menu.shop.background_color = '#1a1a2e'
    const html = await render(menu)
    expect(html).toContain('--zm-bg:#1a1a2e')
    expect(html).toContain('--zm-text:#f7f5f2')
    expect(html).toContain('color-scheme:dark')
    menu.shop.background_color = null
    menu.shop.text_color = '#0b3d2e'
    const light = await render(menu)
    expect(light).toContain('--zm-text:#0b3d2e')
    expect(light).toContain('color-scheme:light')
  })

  it('load animation (D-096): a class on the root, block order and item order as variables', async () => {
    const still = await render(sampleMenu())
    expect(still).not.toContain('zm--anim')
    for (const animation of ['fade', 'rise', 'cascade'] as const) {
      const menu = sampleMenu()
      menu.shop.load_animation = animation
      const html = await render(menu)
      expect(html).toContain(`zm--anim zm--anim-${animation}`)
    }
    // Hours 1, contact 2, Rekomendasi 3, tabs 4, then the categories from 5.
    expect(still).toMatch(/class="zm-hours zm-anim" style="--zm-i:1;"/)
    expect(still).toMatch(/id="zm-c-[^"]+c1" class="zm-cat zm-anim" style="--zm-i:5;"/)
    expect(still).toMatch(/id="zm-c-[^"]+c2" class="zm-cat zm-anim" style="--zm-i:6;"/)
    expect(still).toContain('style="--zm-j:2;" data-testid="menu-item"')
    // The cover and header never animate (first screen and LCP at once).
    expect(still).not.toMatch(/zm-(cover|head)[^"]*zm-anim/)
  })

  it('semantic markup for search engines, screen readers and AI agents', async () => {
    const html = await render(sampleMenu({ photos: true }))
    expect(html.startsWith('<main')).toBe(true)
    expect(html).toContain('<h1 class="zm-name">Kopi Demo</h1>')
    expect(html).toContain('<address class="zm-address">Jl. Braga No. 12, Bandung</address>')
    expect(html).toContain('<data class="zm-price" value="25000">Rp 25.000</data>')
    expect(html).toMatch(/<h3 class="zm-item-name">Latte<\/h3>/)
    expect(html).toMatch(
      /aria-labelledby="zm-h-[^"]+c1"[^>]*>\s*<h2 id="zm-h-[^"]+c1" class="zm-h2">Kopi<\/h2>/,
    )
    expect(html).toContain('alt="Foto Kopi Demo 1"')
    expect(html).toContain('href="#zm-c-')
    // Inside the dashboard the preview must not add a second <main>.
    expect((await render(sampleMenu(), 'id', true)).startsWith('<div')).toBe(true)
  })

  it('recommended items get a thumbs-up badge named for screen readers and agents', async () => {
    for (const [locale, name] of [
      ['id', 'Rekomendasi'],
      ['en', 'Recommended'],
    ] as const) {
      const html = await render(sampleMenu(), locale)
      const badges = html.match(/<span class="zm-badge zm-badge--rec"[^>]*>/g) ?? []
      // Kopi Susu Gula Aren and Croissant, in their categories only (not in the Rekomendasi row).
      expect(badges).toHaveLength(2)
      for (const b of badges) {
        expect(b).toContain('role="img"')
        expect(b).toContain(`aria-label="${name}"`)
      }
      expect(html).not.toContain('★')
      expect(html).toContain('<path d="M7 10v12">')
    }
  })

  it('modifiers (D-098): "Lihat pilihan" opens one bottom sheet per item with extra prices', async () => {
    const html = await render(sampleMenu())
    // The Latte's button, in its category only (it isn't recommended).
    const buttons = html.match(/<button type="button" class="zm-item-more"[^>]*>/g) ?? []
    expect(buttons).toHaveLength(1)
    expect(buttons[0]).toMatch(/popovertarget="zm-m-[^"]+0002"/)
    expect(html).toContain('<span class="zm-more-label">Lihat pilihan</span>')
    expect(html).toContain('<span class="zm-more-groups">Ukuran · Susu</span>')
    const sheets = html.match(/<div id="zm-m-[^"]+" popover="auto" class="zm-sheet" role="dialog"/g) ?? []
    expect(sheets).toHaveLength(1)
    expect(html).toContain('<h4 class="zm-sheet-group-name">Ukuran</h4>')
    expect(html).toContain('<span>Large</span><data class="zm-price" value="5000">+Rp 5.000</data>')
    // A free option shows no price; owner text is escaped.
    expect(html).toContain('<span>Regular</span><!----></li>')
    expect(html).toContain('Oat &lt;milk&gt;')
    expect(html).toMatch(/popovertargetaction="hide" aria-label="Tutup" title="Tutup" data-zm-close/)
    // D-100: a dimmed close area under the panel catches taps outside it.
    expect(html).toMatch(
      /<button type="button" class="zm-sheet-scrim" popovertarget="zm-m-[^"]+0002" popovertargetaction="hide" tabindex="-1" aria-hidden="true" data-zm-close><\/button><div class="zm-sheet-panel">/,
    )
    expect(await render(sampleMenu(), 'en')).toContain('>See options<')
  })

  it('a recommended item with modifiers opens the same sheet from the Rekomendasi row', async () => {
    const menu = sampleMenu()
    const latte = menu.categories[0]?.items[1]
    if (!latte) throw new Error('fixture')
    latte.recommended = true
    menu.recommended = [...menu.recommended, latte.id]
    const html = await render(menu)
    const targets = [...html.matchAll(/popovertarget="(zm-m-[^"]+0002)"(?! popovertargetaction)/g)].map(
      (m) => m[1],
    )
    expect(targets).toHaveLength(2)
    expect(html.match(/<div id="zm-m-[^"]+0002" popover/g)).toHaveLength(1)
  })
})

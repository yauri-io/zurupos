import { describe, expect, it } from 'vitest'
import { SUPPORT_WHATSAPP, whatsappHelpUrl } from '../app/utils/links'

describe('whatsappHelpUrl', () => {
  it('opens the support number with the message encoded', () => {
    expect(SUPPORT_WHATSAPP).toMatch(/^62\d{8,13}$/)
    expect(whatsappHelpUrl('Halo Zuru, saya butuh bantuan (toko: Kopi & Teh).')).toBe(
      'https://wa.me/6281806907777?text=Halo%20Zuru%2C%20saya%20butuh%20bantuan%20(toko%3A%20Kopi%20%26%20Teh).',
    )
  })
})

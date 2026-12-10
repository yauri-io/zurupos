import { describe, expect, it } from 'vitest'
import { endedOwnerMayOpen, supportLink } from '../app/utils/billing'

describe('an ended shop’s owner (SPEC §19.3, D-103)', () => {
  it('keeps Langganan and Menu online, and nothing else', () => {
    for (const path of ['/billing', '/online-menu', '/online-menu/card'])
      expect(endedOwnerMayOpen(path), path).toBe(true)
    for (const path of ['/', '/menu', '/reports/sales', '/billing-x', '/online-menus', '/settings']) {
      expect(endedOwnerMayOpen(path), path).toBe(false)
    }
  })
})

describe('supportLink', () => {
  it('opens WhatsApp with the text encoded', () => {
    expect(supportLink('Halo Zuru, saya mau minta salinan data & bantuan')).toBe(
      'https://wa.me/6281806907777?text=Halo%20Zuru%2C%20saya%20mau%20minta%20salinan%20data%20%26%20bantuan',
    )
  })
})

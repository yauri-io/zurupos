// B2 (SPEC §19.3, §19.7): the owner's Langganan page at 375 px, a transfer
// report with a receipt photo, and the banners and route guard per status.
// The status changes are shown by rewriting /auth/me in the browser: the API's
// own enforcement is covered by its integration tests.
import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'

const API = process.env.API_URL ?? 'http://localhost:4000'
const ORIGIN = process.env.DASHBOARD_URL ?? 'http://localhost:3000'
const headers = { 'x-requested-with': 'zuru', origin: ORIGIN }

const owner = {
  shop_name: `Kopi Langganan ${randomUUID().slice(0, 4)}`,
  name: 'Sari',
  email: `e2e-${randomUUID().slice(0, 8)}@test.zurupos.local`,
  password: 'kopi-susu-aren-2026',
  pin: '2580',
}

const noHorizontalScroll = async (page: Page, what: string) => {
  const { scroll, width } = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    width: document.documentElement.clientWidth,
  }))
  expect(scroll, `${what} is wider than the screen`).toBeLessThanOrEqual(width + 1)
}

// A transfer receipt "photo" made in the browser.
const receiptPhoto = async (page: Page): Promise<Buffer> => {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 900
    canvas.height = 1600
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('no canvas')
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, 900, 1600)
    ctx.fillStyle = '#000000'
    ctx.font = '48px sans-serif'
    ctx.fillText('Transfer berhasil', 80, 200)
    ctx.fillText('Rp 120.000', 80, 300)
    return canvas.toDataURL('image/jpeg', 0.9).split(',')[1] ?? ''
  })
  return Buffer.from(base64, 'base64')
}

// Rewrites the subscription in /auth/me (and, for a manager, the permissions).
const fakeStatus = async (page: Page, subscription: Record<string, unknown>, manager = false) => {
  await page.route(`${API}/v1/auth/me`, async (route) => {
    const res = await route.fetch()
    const me = (await res.json()) as Record<string, unknown> & { permissions: string[]; user: object }
    await route.fulfill({
      response: res,
      json: {
        ...me,
        ...(manager
          ? {
              user: { ...me.user, role: 'manager' },
              permissions: me.permissions.filter((p) => !p.startsWith('billing.') && p !== 'reports.view'),
            }
          : {}),
        subscription: { ...(me['subscription'] as object), ...subscription },
      },
    })
  })
}

test('owner pays: Langganan at 375 px, a transfer report with a photo', async ({ page }) => {
  const signup = await page.request.post(`${API}/v1/auth/signup`, { headers, data: owner })
  expect(signup.status(), await signup.text()).toBe(201)

  await page.goto('/')
  await page.getByRole('navigation').getByRole('link', { name: 'Langganan' }).click()
  await expect(page).toHaveURL(/\/billing$/)
  await page.setViewportSize({ width: 375, height: 812 })
  await page.reload()

  await expect(page.getByTestId('billing-status')).toHaveText('Masa uji')
  await expect(page.getByText(/Masa uji gratis sampai .* \(14 hari lagi\)\./)).toBeVisible()
  await expect(page.getByTestId('reference-code')).toHaveText(/^ZURU-[0-9A-HJKMNP-TV-Z]{4}$/)
  await expect(page.getByTestId('bank')).toContainText('Bank Contoh')
  await expect(page.getByText('Per bulan: Rp 120.000.')).toBeVisible()
  await expect(page.getByTestId('history')).toContainText('Masa uji 14 hari dimulai')
  await expect(page.getByTestId('subscription-banner')).toHaveCount(0)
  await noHorizontalScroll(page, '/billing')

  await page.getByLabel('Nama pengirim').fill('Sari Wulandari')
  await page.getByLabel('Bank pengirim').fill('BRI')
  await page.getByTestId('proof').setInputFiles({
    name: 'bukti.jpg',
    mimeType: 'image/jpeg',
    buffer: await receiptPhoto(page),
  })
  await expect(page.getByText('Jumlah yang kami cocokkan: Rp 120.000.')).toBeVisible()
  await page.getByRole('button', { name: 'Kirim laporan transfer' }).click()

  await expect(page.getByTestId('pending-claim')).toContainText('Rp 120.000')
  await expect(page.getByTestId('pending-claim')).toContainText('Sari Wulandari (BRI)')
  await expect(page.getByRole('button', { name: 'Kirim laporan transfer' })).toHaveCount(0)
  await noHorizontalScroll(page, '/billing after the report')
  await page.screenshot({ path: 'test-results/billing-375.png', fullPage: true })

  const billing = await page.request.get(`${API}/v1/billing`, { headers })
  expect(await billing.json()).toMatchObject({
    can_claim: false,
    pending_claim: { amount: 120000, months: 1, has_proof: true, status: 'pending' },
  })
})

test('banners and the ended guard', async ({ page }) => {
  // Same owner as above, signed in again in a fresh context.
  const login = await page.request.post(`${API}/v1/auth/login`, {
    headers,
    data: { email: owner.email, password: owner.password },
  })
  expect(login.status(), await login.text()).toBe(204)
  await page.setViewportSize({ width: 375, height: 812 })

  // Past due: a banner on every page, with the days until the pause and a link.
  await fakeStatus(page, { status: 'past_due', days_until_pause: 9, pause_from: '2027-01-08' })
  await page.goto('/menu')
  const banner = page.getByTestId('subscription-banner')
  await expect(banner).toContainText('Langganan belum dibayar')
  await expect(banner).toContainText('(9 hari lagi)')
  await noHorizontalScroll(page, '/menu with the banner')
  await banner.getByRole('link', { name: 'Buka Langganan' }).click()
  await expect(page).toHaveURL(/\/billing$/)
  await page.unrouteAll()

  // Ended: the owner keeps Langganan and Menu online only.
  await fakeStatus(page, { status: 'ended', delete_after: '2027-03-25' })
  await page.goto('/menu')
  await expect(page).toHaveURL(/\/billing$/)
  await expect(page.getByTestId('subscription-banner')).toContainText('Langganan berakhir')
  await page.goto('/online-menu')
  await expect(page).toHaveURL(/\/online-menu$/)
  await page.setViewportSize({ width: 1280, height: 800 })
  const nav = page.getByRole('navigation')
  await expect(nav.getByRole('link', { name: 'Langganan' })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Menu online' })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Menu', exact: true })).toHaveCount(0)
  await page.unrouteAll()

  // A manager of an ended shop sees why, and can only sign out.
  await fakeStatus(page, { status: 'ended' }, true)
  await page.goto('/menu')
  await expect(page).toHaveURL(/\/ended$/)
  await expect(page.getByTestId('ended')).toContainText('Hanya pemilik kedai yang bisa membayar')
  await page.unrouteAll()

  // A paused shop's manager: the banner without the link to pay.
  await fakeStatus(page, { status: 'paused', ends_from: '2027-02-23' }, true)
  await page.goto('/menu')
  await expect(page.getByTestId('subscription-banner')).toContainText('Beri tahu pemilik kedai')
  await expect(page.getByTestId('subscription-banner').getByRole('link')).toHaveCount(0)
})

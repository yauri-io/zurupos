// S1 exit criterion (SPEC §20.8, D-105): the owner grants support access, the
// operator opens the shop from the console, edits a recipe, and the owner sees
// the change in the audit log as *Zuru Support (name)*. Turning access off ends
// the open session on its next request. Also the 375 px check of the support
// screens.
//
// Needs the stack with the console (API :4000, operator API :4100 behind the
// console :3002, dashboard :3000) and an operator account (see ./operator.ts).
// Signs up one shop (signup is rate-limited per IP).
import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { operatorName, signIn } from './operator'

const API = process.env.API_URL ?? 'http://localhost:4000'
const DASHBOARD = process.env.DASHBOARD_URL ?? 'http://localhost:3000'
const headers = { 'x-requested-with': 'zuru', origin: DASHBOARD }

const post = async (page: Page, path: string, data: object) => {
  const res = await page.request.post(`${API}/v1${path}`, { headers, data })
  expect(res.status(), await res.text()).toBe(201)
  return (await res.json()) as { id: string }
}

const pick = async (page: Page, trigger: ReturnType<Page['locator']>, label: string) => {
  await trigger.click()
  await page.getByRole('listbox').last().getByRole('option', { name: label, exact: true }).click()
}

// Nothing on the page is wider than a 375 px phone.
const fitsPhone = async (page: Page) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)

test('owner grants → operator opens the shop → edits a recipe → owner sees it in the audit log', async ({
  page,
  browser,
}) => {
  const shopName = `Kopi Bantuan ${randomUUID().slice(0, 4)}`

  // Owner: a shop with one item and one ingredient, on a phone.
  const ownerContext = await browser.newContext({
    baseURL: DASHBOARD,
    locale: 'id-ID',
    viewport: { width: 375, height: 812 },
  })
  const owner = await ownerContext.newPage()
  const signup = await owner.request.post(`${API}/v1/auth/signup`, {
    headers,
    data: {
      shop_name: shopName,
      name: 'Rina',
      email: `e2e-${randomUUID().slice(0, 8)}@test.zurupos.local`,
      password: 'kopi-susu-aren-2026',
      pin: '2580',
    },
  })
  expect(signup.status(), await signup.text()).toBe(201)
  const kopi = await post(owner, '/categories', { name: 'Kopi', sort: 0 })
  const latte = await post(owner, '/items', { category_id: kopi.id, name: 'Latte', price: 25000 })
  await post(owner, '/ingredients', { name: 'Biji Kopi', base_unit: 'g' })

  // Owner: Settings → Akses bantuan Zuru → 7 hari. The banner shows.
  await owner.goto('/settings#bantuan')
  const card = owner.getByTestId('support-card')
  await expect(card.getByTestId('support-status')).toHaveText('Tidak aktif')
  await expect(card.getByText('Yang tidak bisa')).toBeVisible()
  await card.getByTestId('support-grant-7').click()
  await expect(card.getByTestId('support-status')).toContainText('Aktif sampai')
  await expect(owner.getByTestId('support-banner')).toContainText('Akses bantuan Zuru aktif sampai')
  await fitsPhone(owner)
  await owner.screenshot({ path: 'test-results/support-owner-375.png', fullPage: true })

  // Operator: the shop list shows Bantuan, the detail opens the shop in a new tab.
  await signIn(page)
  await page.goto(`/shops?q=${encodeURIComponent(shopName)}`)
  const row = page.getByRole('row').filter({ hasText: shopName })
  await expect(row).toContainText('sampai')
  await row.getByRole('link', { name: shopName }).click()
  const supportCard = page.getByTestId('support-card')
  await expect(supportCard.getByTestId('support-active')).toContainText('Aktif sampai')
  const [tab] = await Promise.all([
    page.context().waitForEvent('page'),
    supportCard.getByTestId('support-open').click(),
  ])
  await tab.setViewportSize({ width: 375, height: 812 })
  await expect(tab).toHaveURL(new RegExp(`^${DASHBOARD}/menu(\\?|$)`))
  await expect(tab.getByTestId('support-bar')).toContainText(`Mode bantuan Zuru · ${shopName}`)
  // The token is gone from the address bar.
  expect(new URL(tab.url()).hash).toBe('')
  await fitsPhone(tab)
  await tab.screenshot({ path: 'test-results/support-session-375.png', fullPage: true })

  // Support: a recipe for the Latte.
  await tab.goto(`${DASHBOARD}/menu/items/${latte.id}`)
  const recipe = tab.getByTestId('recipe')
  await recipe.getByRole('button', { name: 'Tambah bahan' }).click()
  const line = recipe.locator('> div.flex.gap-2.items-start').first()
  await pick(tab, line.getByRole('button', { name: 'Pilih bahan' }), 'Biji Kopi')
  await line.getByRole('textbox').fill('18')
  await recipe.getByRole('button', { name: 'Simpan resep' }).click()
  await expect(tab.getByText('Tersimpan').first()).toBeVisible()
  await fitsPhone(tab)

  // Support can't open reports: the API says 403.
  const report = await tab.request.get(`${API}/v1/reports/summary`, { headers })
  expect(report.status()).toBe(403)

  // Owner: the audit log shows the change as Zuru Support (name).
  await owner.goto('/audit')
  const entry = owner.getByTestId('audit-entry').filter({ hasText: 'Resep diubah' })
  await expect(entry).toContainText(`Zuru Support (${operatorName()})`)
  await expect(owner.getByTestId('audit-entry').filter({ hasText: 'Tim Zuru masuk ke dasbor' })).toHaveCount(
    1,
  )
  await fitsPhone(owner)
  await owner.screenshot({ path: 'test-results/support-audit-375.png', fullPage: true })

  // Owner turns access off: the support tab ends on its next request.
  await owner.goto('/settings#bantuan')
  await card.getByTestId('support-turn-off').click()
  await owner.getByTestId('support-turn-off-confirm').click()
  await expect(card.getByTestId('support-status')).toHaveText('Tidak aktif')
  await expect(card.getByTestId('support-sessions')).toContainText(operatorName())
  await tab.goto(`${DASHBOARD}/menu`)
  await expect(tab).toHaveURL(`${DASHBOARD}/support/selesai`)
  await expect(tab.getByText('Sesi bantuan selesai')).toBeVisible()

  // Console: Buka toko is gone.
  await page.reload()
  await expect(supportCard.getByTestId('support-open')).toHaveCount(0)
  await ownerContext.close()
})

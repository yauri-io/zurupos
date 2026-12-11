// S2 (SPEC §20.6): an owner downloads the template, uploads a file with one bad
// row (shown, nothing applied), then the Kopi Demo file: preview, apply, the
// menu is there, and uploading the same file again warns about double stock.
// Fixtures: pnpm --filter @zurupos/api exec tsx scripts/menu-import-fixtures.ts
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { expect, test, type Page } from '@playwright/test'

const API = process.env.API_URL ?? 'http://localhost:4000'
const ORIGIN = process.env.DASHBOARD_URL ?? 'http://localhost:3000'
const fixture = (name: string) => fileURLToPath(new URL(`fixtures/${name}`, import.meta.url))

const owner = {
  shop_name: 'Impor E2E',
  name: 'Rina',
  email: `e2e-${randomUUID().slice(0, 8)}@test.zurupos.local`,
  password: 'kopi-susu-aren-2026',
  pin: '2580',
}

const upload = (page: Page, name: string) => page.getByTestId('import-file').setInputFiles(fixture(name))

test('owner imports the Kopi Demo menu from a spreadsheet', async ({ page, request }) => {
  const signup = await request.post(`${API}/v1/auth/signup`, {
    headers: { 'x-requested-with': 'zuru', origin: ORIGIN },
    data: owner,
  })
  expect(signup.status(), await signup.text()).toBe(201)

  await page.goto('/login')
  await page.getByLabel('Email').fill(owner.email)
  await page.getByLabel('Kata sandi').fill(owner.password)
  await page.getByRole('button', { name: 'Masuk' }).click()
  await expect(page.getByText('Halo, Rina!')).toBeVisible()

  await page.goto('/menu/import')
  await expect(page.getByRole('heading', { name: 'Impor menu' })).toBeVisible()

  // The template downloads as an .xlsx.
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('import-template').click(),
  ])
  expect(download.suggestedFilename()).toBe('template-menu-zuru.xlsx')

  // One unknown ingredient: listed with its place, and Terapkan stays off.
  await upload(page, 'kopi-demo-bad.xlsx')
  const errors = page.getByTestId('import-errors')
  await expect(errors).toContainText('Resep · baris 8 · Bahan')
  await expect(errors).toContainText('Bahan ini tidak ada di sheet Bahan maupun di kedai.')
  await expect(page.getByTestId('import-apply')).toBeDisabled()

  // The good file: counts, stock-in with its total, then apply.
  await upload(page, 'kopi-demo.xlsx')
  const preview = page.getByTestId('import-preview')
  await expect(preview).toContainText('Menu: 2 baru')
  await expect(preview).toContainText('Bahan: 8 baru')
  await expect(page.getByTestId('import-errors')).toHaveCount(0)
  await expect(page.getByTestId('import-stock')).toContainText('Biji Kopi')
  await page.getByTestId('import-apply').click()
  await expect(page.getByTestId('import-applied')).toBeVisible()

  // The same file again: everything unchanged, but stock would be added twice.
  await upload(page, 'kopi-demo.xlsx')
  await expect(page.getByTestId('import-already')).toBeVisible()
  await expect(preview).toContainText('Menu: 2 tetap')

  await page.goto('/menu')
  await expect(page.getByText('Kopi Susu Gula Aren')).toBeVisible()
  await page.getByRole('button', { name: /^Makanan/ }).click()
  await expect(page.getByText('Croissant')).toBeVisible()

  // On a phone (375 px) the preview, errors included, fits without sideways scrolling.
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/menu/import')
  await upload(page, 'kopi-demo-bad.xlsx')
  await expect(page.getByTestId('import-errors')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  await page.getByTestId('import-preview').screenshot({ path: test.info().outputPath('menu-import-375.png') })
})

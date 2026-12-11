// B3 exit criterion (SPEC §19.9): invite → signup → claim → accept → active,
// across the operator console and the owner's dashboard.
//
// Needs the stack with the console (API :4000, operator API :4100 behind the
// console :3002, dashboard :3000) and an operator account (see ./operator.ts).
import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { signIn } from './operator'

const DASHBOARD = process.env.DASHBOARD_URL ?? 'http://localhost:3000'

test('invite → signup → claim → accept → active', async ({ page, browser }) => {
  const shopName = `Kopi Undangan ${randomUUID().slice(0, 4)}`

  // Operator: an invite with a 30-day trial.
  await signIn(page)
  await page.getByRole('navigation').getByRole('link', { name: 'Undangan' }).click()
  await page.getByLabel('Lama masa uji (hari)').fill('30')
  await page.getByLabel('Catatan (untuk siapa, dari mana)').fill('E2E')
  await page.getByRole('button', { name: 'Buat undangan' }).click()
  const link = await page.getByTestId('invite-link').inputValue()
  expect(link).toMatch(new RegExp(`^${DASHBOARD}/signup\\?undangan=[A-Za-z0-9_-]{43}$`))

  // Owner: signs up from the link and reports a transfer.
  const ownerContext = await browser.newContext({ baseURL: DASHBOARD, locale: 'id-ID' })
  const owner = await ownerContext.newPage()
  await owner.goto(link)
  await expect(owner.getByText('Anda diundang ZuruPOS.', { exact: false })).toBeVisible()
  await owner.getByLabel('Nama toko').fill(shopName)
  await owner.getByLabel('Nama Anda').fill('Rina')
  await owner.getByLabel('Email').fill(`e2e-${randomUUID().slice(0, 8)}@test.zurupos.local`)
  await owner.getByLabel('Kata sandi').fill('kopi-susu-aren-2026')
  await owner.getByLabel('PIN').fill('2580')
  await owner.getByRole('button', { name: 'Daftar' }).click()
  await expect(owner).not.toHaveURL(/\/signup/)
  await owner.goto('/billing')
  await expect(owner.getByTestId('billing-status')).toHaveText('Masa uji')
  await expect(owner.getByText(/\(30 hari lagi\)/)).toBeVisible()
  await owner.getByLabel('Nama pengirim').fill('Rina Kusuma')
  await owner.getByLabel('Bank pengirim').fill('BCA')
  await owner.getByRole('button', { name: 'Kirim laporan transfer' }).click()
  await expect(owner.getByTestId('pending-claim')).toContainText('Rp 120.000')

  // The same link can't be used twice.
  const again = await ownerContext.newPage()
  await again.goto(link)
  await again.getByLabel('Nama toko').fill('Lagi')
  await again.getByLabel('Nama Anda').fill('Lagi')
  await again.getByLabel('Email').fill(`e2e-${randomUUID().slice(0, 8)}@test.zurupos.local`)
  await again.getByLabel('Kata sandi').fill('kopi-susu-aren-2026')
  await again.getByLabel('PIN').fill('2580')
  await again.getByRole('button', { name: 'Daftar' }).click()
  await expect(
    again.getByRole('region').getByText('Link undangan tidak berlaku', { exact: false }),
  ).toBeVisible()

  // Operator: the claim is in the queue; Terima opens Record payment filled in.
  await page.getByRole('navigation').getByRole('link', { name: 'Klaim' }).click()
  const card = page.getByTestId('claim').filter({ hasText: shopName })
  await expect(card).toContainText('Rp 120.000')
  await expect(card).toContainText('Rina Kusuma, BCA')
  await card.getByRole('link', { name: 'Terima' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('Terima klaim ini')).toBeVisible()
  await expect(dialog.getByLabel('Jumlah diterima')).toHaveValue('120000')
  await dialog.getByLabel('Referensi bank (opsional)').fill('BCA 0001')
  await dialog.getByRole('button', { name: 'Catat pembayaran' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByTestId('shop-status')).toHaveText('Aktif')
  await expect(page.getByTestId('events')).toContainText(
    /Pembayaran dicatat · Rp 120\.000 · 1 bulan · Kuitansi ZR-\d{4}-\d{5}/,
  )
  await page.screenshot({ path: 'test-results/shop-detail.png', fullPage: true })

  // Owner: active, the claim accepted.
  await owner.reload()
  await expect(owner.getByTestId('billing-status')).toHaveText('Aktif')
  await expect(owner.getByTestId('pending-claim')).toHaveCount(0)
  await ownerContext.close()

  // The queue no longer has it.
  await page.getByRole('navigation').getByRole('link', { name: 'Klaim' }).click()
  await expect(page.getByTestId('claim').filter({ hasText: shopName })).toHaveCount(0)
})

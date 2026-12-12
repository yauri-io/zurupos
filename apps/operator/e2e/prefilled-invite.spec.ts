// S3 exit criterion (SPEC §20.7, §20.8): *Daftarkan toko* → the invite email
// in Mailpit → signup with the shop and a locked email filled in → the console
// shows the shop as a 90-day trial with its promoter and support access on.
//
// Needs the stack with the console (API :4000, operator API :4100 behind the
// console :3002, dashboard :3000, worker, Mailpit :8025) and an operator
// account (see ./operator.ts). Signs up one shop.
import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { signIn } from './operator'

const DASHBOARD = process.env.DASHBOARD_URL ?? 'http://localhost:3000'
const MAILPIT = process.env.MAILPIT_API_URL ?? 'http://localhost:8025'

test('Daftarkan toko → email → signup → trial with the promoter', async ({ page, browser }) => {
  const tag = randomUUID().slice(0, 6)
  const shopName = `Kopi Pilot ${tag}`
  const email = `e2e-pilot-${tag}@test.zurupos.local`

  // Operator: a pre-filled invite with the pilot's 90 days and a promoter.
  await signIn(page)
  await page.getByRole('navigation').getByRole('link', { name: 'Undangan' }).click()
  await page.getByLabel('Nama toko').fill(shopName)
  await page.getByLabel('Nama pemilik').fill('Rina Wijaya')
  await page.getByLabel('Email pemilik').fill(email)
  await page.getByLabel('WhatsApp pemilik').fill('0812-3456-7890')
  await page.getByRole('button', { name: '90 hari (pilot)' }).click()
  await expect(page.getByLabel('Lama masa uji (hari)')).toHaveValue('90')
  await page.getByLabel('Promotor').fill('Budi (Pasar Santa)')
  await page.getByRole('button', { name: 'Daftarkan dan kirim email' }).click()
  await expect(page.getByTestId('invite-emailed')).toContainText(email)
  const link = await page.getByTestId('invite-link').inputValue()
  expect(link).toMatch(new RegExp(`^${DASHBOARD}/signup\\?undangan=[A-Za-z0-9_-]{43}$`))
  await expect(page.getByTestId('invites-waiting')).toContainText(shopName)
  await page.screenshot({ path: 'test-results/invites.png', fullPage: true })

  // The worker delivers the email with the same link.
  let message: { Text: string } | null = null
  await expect(async () => {
    const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`)
    const found = (await res.json()) as { messages: { ID: string; Subject: string }[] }
    expect(found.messages.map((m) => m.Subject)).toEqual([`[ZuruPOS] Undangan untuk ${shopName}`])
    message = (await (await fetch(`${MAILPIT}/api/v1/message/${found.messages[0]?.ID}`)).json()) as {
      Text: string
    }
  }).toPass({ timeout: 30_000 })
  expect(message?.Text).toContain(link)

  // Owner, on a phone: everything filled in, the email locked; ticks the consent box.
  const ownerContext = await browser.newContext({
    baseURL: DASHBOARD,
    locale: 'id-ID',
    viewport: { width: 375, height: 812 },
  })
  const owner = await ownerContext.newPage()
  await owner.goto(link)
  await expect(owner.getByLabel('Nama toko')).toHaveValue(shopName)
  await expect(owner.getByLabel('Nama Anda')).toHaveValue('Rina Wijaya')
  await expect(owner.getByTestId('signup-email')).toHaveValue(email)
  await expect(owner.getByTestId('signup-email')).toHaveAttribute('readonly', '')
  await owner.getByRole('button', { name: 'Apa saja yang bisa dilakukan tim Zuru?' }).click()
  await expect(owner.getByText('Membuat atau membatalkan pesanan')).toBeVisible()
  expect(await owner.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  await owner.screenshot({ path: 'test-results/signup-prefilled-375.png', fullPage: true })
  await owner.getByLabel('Izinkan tim Zuru membantu menyiapkan toko selama 7 hari').check()
  await owner.getByLabel('Kata sandi').fill('kopi-susu-aren-2026')
  await owner.getByLabel('PIN').fill('2580')
  await owner.getByRole('button', { name: 'Daftar' }).click()
  await expect(owner).not.toHaveURL(/\/signup/)
  await owner.goto('/billing')
  await expect(owner.getByTestId('billing-status')).toHaveText('Masa uji')
  await expect(owner.getByText(/\(90 hari lagi\)/)).toBeVisible()
  await ownerContext.close()

  // Operator: no longer waiting; the shop is a trial with the promoter and support on.
  await page.reload()
  await expect(page.getByTestId('invites-waiting').getByText(shopName)).toHaveCount(0)
  await page.getByRole('navigation').getByRole('link', { name: 'Toko' }).click()
  await page.getByPlaceholder('Nama, pemilik, email, kode, telepon').fill(shopName)
  const row = page.getByRole('row').filter({ hasText: shopName })
  await expect(row).toContainText('Budi (Pasar Santa)')
  await expect(row).toContainText('Masa uji')
  await expect(row).toContainText('sampai')
  await row.getByRole('link', { name: shopName }).click()
  await expect(page.getByTestId('shop-status')).toHaveText('Masa uji')
  await expect(page.getByTestId('shop-promoter')).toHaveText('Budi (Pasar Santa)')
})

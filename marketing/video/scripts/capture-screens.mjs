#!/usr/bin/env node
// Capture dashboard screens of the local demo shop ("Kopi Demo") for the videos.
// Phone-sized: 430 px wide viewport at 2× (PNG 860×1864), Bahasa UI, no cursor.
//
//   node marketing/video/scripts/capture-screens.mjs            # all screens
//   node marketing/video/scripts/capture-screens.mjs stok resep # only names containing these words
//
// Needs the local stack and the demo seed (apps/api/scripts/seed-demo.ts), and uses
// the dashboard's Playwright with the installed Google Chrome (no browser download).
// The demo orders end on the day the shop was seeded, so the browser clock is set to
// 19:30 WIB on the last day with orders (override with DEMO_DAY=YYYY-MM-DD): the home
// screen then shows that day as "today". Nothing is saved: forms are filled, not submitted.
import { appendFile, mkdir } from 'node:fs/promises'
import { createRequire } from 'node:module'

const require = createRequire(new URL('../../../apps/dashboard/package.json', import.meta.url))
const { chromium } = require('@playwright/test')

const DASH = process.env.DASHBOARD_URL ?? 'http://localhost:3000'
const API = process.env.API_URL ?? 'http://localhost:4000'
const OUT = new URL('../public/screens/', import.meta.url).pathname
const DEBUG = new URL('../out/', import.meta.url).pathname // git-ignored
const OWNER = { email: 'owner@demo.zurupos.local', password: 'demo-kopi-2026' }
const MAILPIT = process.env.MAILPIT_URL ?? 'http://localhost:8025'
const ITEM = 'Kopi Susu Gula Aren'
const EMAIL_SUBJECT = 'Stok menipis: Susu Segar'
const only = process.argv.slice(2)

const headers = { 'x-requested-with': 'zuru', origin: DASH }
const addDays = (day, n) => {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

const browser = await chromium.launch({ channel: 'chrome' })
const context = await browser.newContext({
  viewport: { width: 430, height: 932 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  locale: 'id-ID',
  timezoneId: 'Asia/Jakarta',
  colorScheme: 'light',
})
// No scrollbars in the captures.
await context.addInitScript(() => {
  const css = '*::-webkit-scrollbar{display:none!important}*{scrollbar-width:none!important}'
  document.addEventListener('DOMContentLoaded', () => {
    const s = document.createElement('style')
    s.textContent = css
    document.head.append(s)
  })
})

// Sign in through the API; the cookie is shared with the pages of this context.
const login = await context.request.post(`${API}/v1/auth/login`, { headers, data: OWNER })
if (!login.ok()) throw new Error(`login → ${login.status()} ${await login.text()}`)
const api = async (path) => {
  const res = await context.request.get(`${API}/v1${path}`, { headers })
  if (!res.ok()) throw new Error(`GET ${path} → ${res.status()}`)
  return res.json()
}

let day = process.env.DEMO_DAY
if (!day) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' })
  const { days } = await api(`/reports/daily?from=${addDays(today, -40)}&to=${today}`)
  day = days.filter((d) => d.orders > 0).at(-1)?.business_date
  if (!day) throw new Error('No demo orders in the last 40 days: seed the demo shop first')
}
const week = `from=${addDays(day, -6)}&to=${day}`
const item = (await api('/items')).items.find((i) => i.name === ITEM)
if (!item) throw new Error(`Menu item "${ITEM}" not found`)
console.log(`Demo day ${day}, saving to ${OUT}`)

const page = await context.newPage()
await page.clock.setFixedTime(new Date(`${day}T19:30:00+07:00`))
await mkdir(OUT, { recursive: true })
await mkdir(DEBUG, { recursive: true })

const emailId = async () => {
  const q = encodeURIComponent(`subject:"${EMAIL_SUBJECT}"`)
  const res = await context.request.get(`${MAILPIT}/api/v1/search?query=${q}&limit=1`)
  const id = (await res.json()).messages?.[0]?.ID
  if (!id) throw new Error(`No "${EMAIL_SUBJECT}" email in Mailpit yet`)
  return id
}
const open = async (path) => {
  await page.goto(`${DASH}${path}`)
  await page.waitForLoadState('networkidle')
}
let clip // set by a screen to crop its capture; reset for every screen
const shot = async (name) => {
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${OUT}${name}.png`, animations: 'disabled', caret: 'hide', clip })
  console.log(`  ✓ ${name}.png`)
}
// Scroll the page's scroll container so the element sits just under the top bar.
const scrollTo = (locator) =>
  locator.first().evaluate((el) => {
    let p = el.parentElement
    while (p && !(p.scrollHeight > p.clientHeight && /(auto|scroll)/.test(getComputedStyle(p).overflowY))) {
      p = p.parentElement
    }
    const top = el.getBoundingClientRect().top
    if (p) p.scrollTop += top - p.getBoundingClientRect().top - 12
    else window.scrollBy(0, top - 76)
  })
const heading = (name) => page.getByRole('heading', { name, exact: false })

const screens = {
  'dash-beranda': async () => {
    await open('/')
    await page.getByText('Penjualan bersih hari ini').waitFor()
  },
  'dash-stok': async () => {
    await open('/inventory')
    await page.getByText('Susu Segar').first().waitFor()
  },
  'dash-stok-menipis': async () => {
    await open('/inventory')
    await page.getByRole('combobox').filter({ hasText: 'Semua bahan' }).click()
    await page.getByRole('option', { name: /menipis/i }).click()
    await page.waitForTimeout(300)
  },
  'dash-stok-susu-segar': async () => {
    await open('/inventory')
    await scrollTo(page.getByText('Susu Oat', { exact: true }))
  },
  'dash-stok-masuk': async () => {
    await open('/inventory/stock-in')
    await page.getByTestId('ingredient').click()
    await page.keyboard.type('Susu Segar')
    await page.getByRole('option', { name: /^Susu Segar \(/ }).click()
    await page.getByRole('switch').click()
    await page.getByLabel('Jumlah').pressSequentially('12')
    await page.getByLabel('Total harga beli').pressSequentially('264.000')
    await page.evaluate(() => document.activeElement?.blur()) // no focus ring
  },
  'dash-laporan-penjualan': async () => {
    await open(`/reports/sales?${week}`)
    await page.getByTestId('summary').waitFor()
  },
  'dash-laporan-penjualan-per-jam': async () => {
    await open(`/reports/sales?${week}`)
    await scrollTo(heading('Per jam'))
  },
  'dash-laporan-pembayaran': async () => {
    await open(`/reports/payments?${week}`)
    await page.getByText('Total diterima').first().waitFor()
  },
  'dash-margin': async () => {
    await open(`/reports/margin?${week}`)
    await page.getByText('Margin %').first().waitFor()
  },
  'dash-margin-per-menu': async () => {
    await open(`/reports/margin?${week}`)
    await scrollTo(page.getByRole('heading', { level: 2 }).first())
  },
  'dash-menu': async () => {
    await open('/menu')
    await page.getByTestId('items').waitFor()
  },
  'dash-tambah-menu': async () => {
    await open('/menu')
    await page.getByRole('button', { name: 'Tambah menu' }).click()
    const dialog = page.getByRole('dialog')
    const inputs = dialog.locator('input')
    await inputs.nth(0).pressSequentially(ITEM)
    await inputs.nth(1).pressSequentially('22.000')
    await page.evaluate(() => document.activeElement?.blur()) // no focus ring
  },
  'dash-resep': async () => {
    await open(`/menu/items/${item.id}`)
    await page.getByTestId('recipe').waitFor()
  },
  'dash-grup-pilihan': async () => {
    await open(`/menu/items/${item.id}`)
    await scrollTo(heading('Grup pilihan'))
  },
  // The latest low-stock email for Susu Segar, as Mailpit shows it and as the bare HTML.
  'email-stok-menipis-susu-segar-mailpit': async () => {
    await page.goto(`${MAILPIT}/view/${await emailId()}`)
    await page.getByText(EMAIL_SUBJECT).filter({ visible: true }).first().waitFor()
    await page.waitForTimeout(800) // the HTML part loads in an iframe
  },
  // Cropped to the email itself (16 px margin), for a mail-app frame in the video.
  'email-stok-menipis-susu-segar': async () => {
    await page.goto(`${MAILPIT}/view/${await emailId()}.html`)
    clip = await page.evaluate(() => {
      // Measure the text itself: block elements stretch to the full width.
      let bottom = 0
      let right = 0
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      const range = document.createRange()
      while (walker.nextNode()) {
        if (!walker.currentNode.textContent.trim()) continue
        range.selectNodeContents(walker.currentNode)
        const b = range.getBoundingClientRect()
        bottom = Math.max(bottom, b.bottom)
        right = Math.max(right, b.right)
      }
      return { x: 0, y: 0, width: Math.min(innerWidth, Math.ceil(right + 16)), height: Math.ceil(bottom + 16) }
    })
  },
  'dash-pratinjau': async () => {
    await open(`/menu/items/${item.id}`)
    await page.getByRole('checkbox', { name: /^Large/ }).first().click()
    await page.getByRole('checkbox', { name: /^Oat milk/ }).first().click()
    await page.waitForLoadState('networkidle')
    await scrollTo(heading('Pratinjau pemakaian bahan'))
  },
}

let failed = 0
for (const [name, prepare] of Object.entries(screens)) {
  if (only.length && !only.some((w) => name.includes(w))) continue
  try {
    clip = undefined
    await prepare()
    await shot(name)
  } catch (err) {
    failed++
    console.error(`  ✗ ${name}: ${err.message.split('\n')[0]}`)
    await appendFile(`${DEBUG}capture-errors.log`, `${new Date().toISOString()} ${name}\n${err.stack}\n\n`)
    await page.screenshot({ path: `${DEBUG}failed-${name}.png` }).catch(() => {})
    console.error(`    details: marketing/video/out/capture-errors.log`)
  }
}
await browser.close()
process.exit(failed ? 1 : 0)

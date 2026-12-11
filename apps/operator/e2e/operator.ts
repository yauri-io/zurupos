// Signing in to the console for the e2e specs. Either set E2E_OPERATOR_EMAIL,
// E2E_OPERATOR_PASSWORD and E2E_OPERATOR_SECRET (the setup key), or leave them
// unset to create an operator with `pnpm --filter @zurupos/api operator:create`
// against the dev database (named E2E_OPERATOR_NAME, default "Dewi").
import { execFileSync } from 'node:child_process'
import { createHmac, randomUUID } from 'node:crypto'
import { expect, type Page } from '@playwright/test'

const base32 = (s: string): Buffer => {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
  let bits = 0
  let value = 0
  const out: number[] = []
  for (const c of s.replace(/=+$/, '').toUpperCase()) {
    value = (value << 5) | alphabet.indexOf(c)
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255)
      bits -= 8
    }
  }
  return Buffer.from(out)
}

// RFC 6238, SHA-1, 6 digits, 30 s.
const totp = (secret: string, at = Date.now()): string => {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)))
  const mac = createHmac('sha1', base32(secret)).update(counter).digest()
  const offset = (mac[mac.length - 1] ?? 0) & 15
  const n = (mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000
  return String(n).padStart(6, '0')
}

export const operator = (() => {
  const email = process.env.E2E_OPERATOR_EMAIL
  const password = process.env.E2E_OPERATOR_PASSWORD
  const secret = process.env.E2E_OPERATOR_SECRET
  if (email && password && secret) return { email, password, secret }
  const made = { email: `e2e-ops-${randomUUID().slice(0, 8)}@zurupos.local`, password: 'e2e-operator-2026' }
  const out = execFileSync('pnpm', ['--filter', '@zurupos/api', 'operator:create', made.email], {
    cwd: new URL('../../..', import.meta.url).pathname,
    env: {
      ...process.env,
      OPERATOR_NEW_PASSWORD: made.password,
      OPERATOR_NEW_NAME: process.env.E2E_OPERATOR_NAME ?? 'Dewi',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  }).toString()
  const key = /setup key: ([A-Z2-7]+)/.exec(out)?.[1]
  if (!key) throw new Error(`operator:create gave no setup key:\n${out}`)
  return { ...made, secret: key }
})()

// The name the shop sees, *Zuru Support (name)* (D-106: the email's local part
// when the operator has none).
export const operatorName = (): string =>
  process.env.E2E_OPERATOR_NAME ??
  (process.env.E2E_OPERATOR_EMAIL ? (operator.email.split('@')[0] ?? '') : 'Dewi')

export const signIn = async (page: Page) => {
  await page.goto('/login')
  await page.getByLabel('Email').fill(operator.email)
  await page.getByLabel('Kata sandi').fill(operator.password)
  // A code is good once; wait for a fresh 30 s step if this one is nearly over.
  if (Date.now() % 30_000 > 25_000) await page.waitForTimeout(30_000 - (Date.now() % 30_000) + 200)
  await page.getByLabel('Kode autentikator (6 angka)').fill(totp(operator.secret))
  await page.getByRole('button', { name: 'Masuk' }).click()
  await expect(page.getByRole('heading', { name: 'Ringkasan' })).toBeVisible()
}

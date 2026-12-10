// SPEC §19.7 (B2): the owner's Langganan page and *Saya sudah transfer* claims.
// The amount comes from the price, never the client; one pending claim at a
// time; the receipt photo is re-encoded into the private store only.
import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { TEST_MEDIA_DIR, TEST_PRIVATE_MEDIA_DIR } from '../helpers.js'
import { APP_HEADERS, createTestApp, headersFor, type Creds, type TestApp } from '../support/app.js'
import { factsFor, ownerPool, setFacts, shopDay } from '../support/billing.js'
import { phonePhoto, solidImage } from '../support/images.js'
import { api } from '../support/menu.js'
import { appPool, inTx } from '../support/pg.js'
import { roleShop, type RoleShop } from '../support/roles.js'

const YEARLY = 1_200_000n
let t: TestApp
let s: RoleShop
const pool = appPool(2)
const owner = ownerPool()

beforeAll(async () => {
  t = await createTestApp({
    billing: { yearlyPrice: YEARLY, qrisImageUrl: 'https://dl.zurupos.test/qris.png' },
  })
  s = await roleShop(t.app, 'claims')
})
afterAll(async () => {
  await t.close()
  await pool.end()
  await owner.end()
})
// Each test starts in a trial with no claims.
beforeEach(async () => {
  await setFacts(owner, s.tenantId, {
    ...(await factsFor(owner, s.tenantId, 'trial')),
    yearly_offered: false,
  })
  await inTx(owner, s.tenantId, (c) =>
    c.query('delete from payment_claims where tenant_id = $1', [s.tenantId]),
  )
})

type Part = { name: string; value: string } | { name: string; file: Buffer; filename?: string }
const form = (parts: Part[]) => {
  const boundary = `----zuruclaim${Math.random().toString(16).slice(2)}`
  const chunks: Buffer[] = []
  for (const p of parts) {
    chunks.push(
      Buffer.from(
        'file' in p
          ? `--${boundary}\r\nContent-Disposition: form-data; name="${p.name}"; filename="${p.filename ?? 'bukti.jpg'}"\r\nContent-Type: image/jpeg\r\n\r\n`
          : `--${boundary}\r\nContent-Disposition: form-data; name="${p.name}"\r\n\r\n`,
      ),
      'file' in p ? p.file : Buffer.from(p.value),
      Buffer.from('\r\n'),
    )
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`))
  return { payload: Buffer.concat(chunks), type: `multipart/form-data; boundary=${boundary}` }
}
const fields = async (over: Record<string, string> = {}): Promise<Part[]> =>
  Object.entries({
    months: '1',
    transferred_on: await shopDay(owner, s.tenantId),
    sender_name: 'Dina Lestari',
    sender_bank: 'BCA',
    ...over,
  }).map(([name, value]) => ({ name, value }))
const claim = (parts: Part[], creds: Creds = s.as.owner) => {
  const f = form(parts)
  return t.app.inject({
    method: 'POST',
    url: '/v1/billing/claims',
    headers: { ...APP_HEADERS, ...headersFor(creds), 'content-type': f.type },
    payload: f.payload,
  })
}
type Page = {
  subscription: { status: string }
  reference_code: string
  price: { monthly: number; yearly: number | null }
  transfer: Record<string, string | null>
  can_claim: boolean
  pending_claim: { months: number; amount: number; has_proof: boolean; status: string } | null
  events: { kind: string; days: number | null; trial_ends_at: string | null }[]
}
const page = async () => (await api(t.app, s.as.owner, 'GET', '/v1/billing')).json<Page>()
const stored = () =>
  inTx(pool, s.tenantId, async (c) => {
    const { rows } = await c.query<{
      amount: bigint
      months: number
      proof_media_key: string | null
      status: string
    }>('select amount, months, proof_media_key, status from payment_claims where tenant_id = $1', [
      s.tenantId,
    ])
    return rows
  })
const privateFiles = async () => {
  try {
    return await readdir(join(TEST_PRIVATE_MEDIA_DIR, 'p'))
  } catch {
    return []
  }
}
const code = (res: { json: () => unknown }) =>
  (res.json() as { error: { code: string; details: unknown } }).error

describe('the Langganan page', () => {
  it('shows the status, price, transfer details, reference code and history', async () => {
    const p = await page()
    expect(p).toMatchObject({
      subscription: { status: 'trial' },
      price: { monthly: 120000, yearly: null },
      transfer: {
        bank_name: 'Bank Contoh',
        account_number: '0000000000',
        account_holder: 'ZuruPOS (contoh)',
        qris_image_url: 'https://dl.zurupos.test/qris.png',
      },
      can_claim: true,
      pending_claim: null,
    })
    expect(p.reference_code).toMatch(/^ZURU-[0-9A-HJKMNP-TV-Z]{4}$/)
    expect(p.events).toEqual([expect.objectContaining({ kind: 'trial_started', days: 14 })])
  })

  it('offers 12 months only when the operator offered it', async () => {
    await setFacts(owner, s.tenantId, { yearly_offered: true })
    expect((await page()).price).toEqual({ monthly: 120000, yearly: 1200000 })
  })
})

describe('claims', () => {
  it('stores the price, whatever the client says', async () => {
    const withAmount = await claim([...(await fields()), { name: 'amount', value: '1000' }])
    expect(withAmount.statusCode).toBe(400)
    expect(code(withAmount)).toMatchObject({ code: 'VALIDATION', details: { field: 'amount' } })

    const res = await claim(await fields())
    expect(res.statusCode, res.body).toBe(201)
    expect(res.json<Page>()).toMatchObject({
      can_claim: false,
      pending_claim: { months: 1, amount: 120000, has_proof: false, status: 'pending' },
    })
    expect(await stored()).toEqual([{ amount: 120000n, months: 1, proof_media_key: null, status: 'pending' }])
  })

  it('a second pending claim is refused, also from parallel requests', async () => {
    const both = await Promise.all([claim(await fields()), claim(await fields())])
    expect(both.map((r) => r.statusCode).sort()).toEqual([201, 409])
    const again = await claim(await fields())
    expect(again.statusCode).toBe(409)
    expect(code(again)).toMatchObject({ code: 'CONFLICT', details: { reason: 'claim_pending' } })
    expect(await stored()).toHaveLength(1)
  })

  it('12 months only with a yearly offer, at the yearly price', async () => {
    const refused = await claim(await fields({ months: '12' }))
    expect(code(refused)).toMatchObject({ code: 'VALIDATION', details: { problem: 'yearly_not_offered' } })
    await setFacts(owner, s.tenantId, { yearly_offered: true })
    expect((await claim(await fields({ months: '12' }))).statusCode).toBe(201)
    expect((await stored())[0]).toMatchObject({ amount: YEARLY, months: 12 })
  })

  it.each([
    ['months', { months: '3' }, 'one_or_twelve'],
    ['a future transfer date', { transferred_on: '2099-01-01' }, 'future'],
    ['a transfer date over 60 days ago', { transferred_on: '2020-01-01' }, 'too_old'],
    ['an impossible date', { transferred_on: '2026-02-30' }, 'not_a_date'],
    ['an empty sender', { sender_name: '   ' }, 'length'],
    ['a long bank name', { sender_bank: 'x'.repeat(61) }, 'length'],
  ])('refuses %s', async (_, over, problem) => {
    const res = await claim(await fields(over))
    expect(res.statusCode).toBe(400)
    expect(code(res)).toMatchObject({ code: 'VALIDATION', details: { problem } })
    expect(await stored()).toEqual([])
  })

  it('works while paused and ended (paying is how a shop comes back)', async () => {
    await setFacts(owner, s.tenantId, await factsFor(owner, s.tenantId, 'ended'))
    expect((await claim(await fields())).statusCode).toBe(201)
  })

  it('is refused while the shop is free with no end date (D-102)', async () => {
    await setFacts(owner, s.tenantId, { free_since: new Date() })
    expect((await page()).can_claim).toBe(false)
    const res = await claim(await fields())
    expect(code(res)).toMatchObject({ code: 'CONFLICT', details: { reason: 'free' } })
    await setFacts(owner, s.tenantId, { free_until: await shopDay(owner, s.tenantId, 20) })
    expect((await page()).can_claim).toBe(true)
  })

  it('a manager cannot claim', async () => {
    expect((await claim(await fields(), s.as.manager)).statusCode).toBe(403)
  })
})

describe('the receipt photo', () => {
  it('is re-encoded into the private store, never under the public prefix', async () => {
    const res = await claim([...(await fields()), { name: 'proof', file: await phonePhoto() }])
    expect(res.statusCode, res.body).toBe(201)
    expect(res.json<Page>().pending_claim?.has_proof).toBe(true)
    const [row] = await stored()
    const key = row?.proof_media_key ?? ''
    expect(key).toMatch(/^[0-9a-f]{32}$/)

    const file = await readFile(join(TEST_PRIVATE_MEDIA_DIR, 'p', `${key}.webp`))
    expect(file.subarray(0, 4).toString('latin1')).toBe('RIFF')
    expect(file.subarray(8, 12).toString('latin1')).toBe('WEBP')
    expect(file.toString('latin1')).not.toContain('ZZGPS')

    // Nowhere in the public media folder, and not reachable under /media.
    await expect(stat(join(TEST_MEDIA_DIR, 'p', `${key}.webp`))).rejects.toThrow()
    await expect(stat(join(TEST_MEDIA_DIR, 'm', `${key}.webp`))).rejects.toThrow()
    for (const url of [`/media/p/${key}.webp`, `/media/../private-media/p/${key}.webp`]) {
      expect((await t.app.inject({ method: 'GET', url })).statusCode).toBe(404)
    }
    expect(res.body).not.toContain(key)
    expect((await api(t.app, s.as.owner, 'GET', '/v1/billing')).body).not.toContain(key)
  })

  it('is deleted again when the claim is refused', async () => {
    expect((await claim(await fields())).statusCode).toBe(201)
    const before = await privateFiles()
    const res = await claim([...(await fields()), { name: 'proof', file: await solidImage(800, 600) }])
    expect(res.statusCode).toBe(409)
    expect(await privateFiles()).toEqual(before)
  })

  it('must be an image; nothing is stored otherwise', async () => {
    const before = await privateFiles()
    const res = await claim([
      ...(await fields()),
      { name: 'proof', file: Buffer.from('%PDF-1.7 not a photo') },
    ])
    expect(res.statusCode).toBe(400)
    expect(await stored()).toEqual([])
    expect(await privateFiles()).toEqual(before)
  })

  it('over 2 MB is refused with FILE_TOO_LARGE', async () => {
    const res = await claim([
      ...(await fields()),
      { name: 'proof', file: Buffer.alloc(2 * 1024 * 1024 + 1, 1) },
    ])
    expect(res.statusCode).toBe(413)
    expect(await stored()).toEqual([])
  })
})

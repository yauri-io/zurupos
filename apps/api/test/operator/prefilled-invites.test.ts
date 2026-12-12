// *Daftarkan toko* (SPEC §20.7, S3): an invite carrying the shop and its owner,
// emailed from the operator process. The owner's email is locked server-side;
// resending or changing the email revokes the old link; the consent box adds a
// 7-day support grant only when ticked; the pilot's 90-day trial.
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createDb, type Database } from '../../src/db/kysely.js'
import { processBatch } from '../../src/worker/process.js'
import { smtpSender } from '../../src/worker/providers/smtp.js'
import { BROWSER, createTestApp, uniqueEmail, type TestApp } from '../support/app.js'
import { ownerPool, shopDay } from '../support/billing.js'
import { createOpsApp, makeOperator, opLogin, type OpsApp } from '../support/operator.js'
import { ignoreIdleError, inTx } from '../support/pg.js'

const env = (name: string) => {
  const value = process.env[name]
  if (!value) throw new Error(`${name} is not set`)
  return value
}
const MAILPIT = process.env['MAILPIT_API_URL'] ?? 'http://localhost:8025'

let ops: OpsApp
let closed: TestApp
let headers: Record<string, string>
let workerDb: Database
const owner = ownerPool()

beforeAll(async () => {
  ops = await createOpsApp()
  closed = await createTestApp({ signupEnabled: false })
  headers = await opLogin(ops.app, await makeOperator(owner, ops.config))
  workerDb = createDb(env('TEST_WORKER_DATABASE_URL'), 2, ignoreIdleError)
})
afterAll(async () => {
  await ops.close()
  await closed.close()
  await workerDb.destroy()
  await owner.end()
})

type Issued = { id: string; trial_days: number; expires_at: string; link: string; emailed_to: string | null }
const tokenOf = (link: string) => new URL(link).searchParams.get('undangan') ?? ''

const prefilled = (label: string, over: object = {}) => ({
  trial_days: 90,
  shop_name: `ZZMARK-${label} Kopi Senja`,
  owner_name: 'Rina Wijaya',
  owner_email: uniqueEmail(label),
  owner_phone: '0812-3456 7890',
  promoter_name: 'Budi (Pasar Santa)',
  note: 'ketemu di pameran',
  ...over,
})

const create = async (payload: object) => {
  const res = await ops.app.inject({ method: 'POST', url: '/op/v1/invites', headers, payload })
  expect(res.statusCode, res.body).toBe(201)
  const invite = res.json<Issued>()
  return { ...invite, token: tokenOf(invite.link) }
}
const opPost = (url: string, payload?: object) =>
  ops.app.inject({ method: 'POST', url: `/op/v1${url}`, headers, ...(payload ? { payload } : {}) })

const readInvite = (invite: string) =>
  closed.app.inject({ method: 'POST', url: '/v1/auth/invite', headers: BROWSER, payload: { invite } })

const signup = (invite: string, over: object = {}) =>
  closed.app.inject({
    method: 'POST',
    url: '/v1/auth/signup',
    headers: BROWSER,
    payload: {
      shop_name: 'Kopi Senja Baru',
      name: 'Rina W.',
      email: uniqueEmail('other'),
      password: 'kopi-susu-aren-2026',
      pin: '2580',
      invite,
      ...over,
    },
  })

const outboxTo = (address: string) =>
  owner.query<{ tenant_id: string | null; kind: string; subject: string; text: string }>(
    `select tenant_id, kind, subject, text from outbox where $1 = any (to_addresses) order by created_at`,
    [address],
  )

const tenantOfEmail = async (email: string) =>
  (
    await owner.query<{ tenant_id: string }>(
      `select tenant_id from users where email = $1 and role = 'owner'`,
      [email],
    )
  ).rows[0]?.tenant_id ?? null

describe('creating a pre-filled invite', () => {
  it('stores the shop and owner, normalises the phone and emails the owner the link, tenantless', async () => {
    const input = prefilled('pf-create')
    const invite = await create(input)
    expect(invite).toMatchObject({ trial_days: 90, emailed_to: input.owner_email })
    const { rows } = await owner.query(
      `select shop_name, owner_name, owner_email::text, owner_phone, promoter_name, trial_days
       from signup_invites where id = $1`,
      [invite.id],
    )
    expect(rows[0]).toEqual({
      shop_name: input.shop_name,
      owner_name: 'Rina Wijaya',
      owner_email: input.owner_email,
      owner_phone: '081234567890',
      promoter_name: 'Budi (Pasar Santa)',
      trial_days: 90,
    })
    const mail = (await outboxTo(input.owner_email)).rows
    expect(mail).toHaveLength(1)
    expect(mail[0]).toMatchObject({ tenant_id: null, kind: 'signup_invite' })
    expect(mail[0]?.subject).toBe(`[ZuruPOS] Undangan untuk ${input.shop_name}`)
    expect(mail[0]?.text).toContain(invite.link)
    expect(mail[0]?.text).toContain('Uji coba gratis 90 hari')
    const log = await owner.query<{ data: unknown }>(
      `select data from operator_log where action = 'invite_created' and data->>'invite_id' = $1`,
      [invite.id],
    )
    expect(log.rows[0]?.data).toMatchObject({ note: 'ketemu di pameran', prefilled: true, trial_days: 90 })
    const list = (await ops.app.inject({ method: 'GET', url: '/op/v1/invites', headers })).json<{
      invites: { id: string; shop_name: string | null; owner_email: string | null }[]
    }>()
    expect(list.invites.find((i) => i.id === invite.id)).toMatchObject({
      shop_name: input.shop_name,
      owner_email: input.owner_email,
    })
  })

  it('a plain invite still sends no email and has no fields', async () => {
    const invite = await create({ trial_days: 14 })
    expect(invite.emailed_to).toBeNull()
    expect((await readInvite(invite.token)).json()).toEqual({
      trial_days: 14,
      shop_name: null,
      owner_name: null,
      owner_email: null,
    })
  })

  it('refuses a half-filled invite and a phone that is not a number', async () => {
    for (const [payload, field] of [
      [{ shop_name: 'Kopi', owner_name: 'Rina' }, 'owner_email'],
      [{ owner_email: uniqueEmail('pf-half'), owner_name: 'Rina' }, 'shop_name'],
      [{ owner_phone: '0812345678' }, 'shop_name'],
      [prefilled('pf-phone', { owner_phone: 'call me' }), 'owner_phone'],
    ] as const) {
      const res = await opPost('/invites', payload)
      expect(res.statusCode, JSON.stringify(payload)).toBe(400)
      expect(res.json()).toMatchObject({ error: { details: { field } } })
    }
    expect(
      (await opPost('/invites', { ...prefilled('pf-email'), owner_email: 'not-an-email' })).statusCode,
    ).toBe(400)
  })
})

describe('the signup page and signup', () => {
  it('reads the pre-filled fields; an unknown token gets the generic error', async () => {
    const input = prefilled('pf-read')
    const invite = await create(input)
    const res = await readInvite(invite.token)
    expect(res.statusCode, res.body).toBe(200)
    expect(res.json()).toEqual({
      trial_days: 90,
      shop_name: input.shop_name,
      owner_name: 'Rina Wijaya',
      owner_email: input.owner_email,
    })
    const unknown = await readInvite('A'.repeat(43))
    expect(unknown.statusCode).toBe(400)
    expect(unknown.json()).toMatchObject({
      error: { details: { field: 'invite', problem: 'invite_invalid' } },
    })
  })

  it('locks the email to the invite: another email in the body is ignored', async () => {
    const input = prefilled('pf-lock')
    const invite = await create(input)
    const other = uniqueEmail('pf-lock-other')
    const res = await signup(invite.token, { email: other })
    expect(res.statusCode, res.body).toBe(201)
    expect(await tenantOfEmail(input.owner_email)).not.toBeNull()
    expect(await tenantOfEmail(other)).toBeNull()
    // Used: the page now says so.
    expect((await readInvite(invite.token)).statusCode).toBe(400)
  })

  it('a 90-day trial with the promoter shows in the console as a trial; no grant without consent', async () => {
    const input = prefilled('pf-trial')
    const invite = await create(input)
    expect((await signup(invite.token)).statusCode).toBe(201)
    const tenantId = (await tenantOfEmail(input.owner_email)) ?? ''
    const row = await ops.db
      .selectFrom('subscriptions')
      .select(sql<string>`trial_ends_at::text`.as('trial_ends_at'))
      .where('tenant_id', '=', tenantId)
      .executeTakeFirst()
    expect(row?.trial_ends_at).toBe(await shopDay(owner, tenantId, 90))
    const detail = await ops.app.inject({ method: 'GET', url: `/op/v1/shops/${tenantId}`, headers })
    expect(detail.json()).toMatchObject({
      shop: { status: 'trial', promoter_name: 'Budi (Pasar Santa)', name: 'Kopi Senja Baru' },
      support: { active_until: null },
    })
    const grants = await inTx(owner, tenantId, (c) => c.query(`select 1 from support_grants`))
    expect(grants.rowCount).toBe(0)
  })

  it('the consent box creates a 7-day support grant and its audit entry', async () => {
    const input = prefilled('pf-consent')
    const invite = await create(input)
    expect((await signup(invite.token, { support_consent: true })).statusCode).toBe(201)
    const tenantId = (await tenantOfEmail(input.owner_email)) ?? ''
    // Tenant tables are FORCE RLS even for their owner: read in the shop's context.
    const { grants, audit } = await inTx(owner, tenantId, async (c) => ({
      grants: (
        await c.query<{ days: number; granted_by_owner: boolean }>(
          `select extract(epoch from g.expires_at - g.starts_at)::int / 86400 as days,
                  g.granted_by_user_id = u.id as granted_by_owner
           from support_grants g join users u on u.tenant_id = g.tenant_id and u.role = 'owner'
           where g.revoked_at is null and g.expires_at > now()`,
        )
      ).rows,
      audit: (
        await c.query<{ data: Record<string, unknown> }>(
          `select data from audit_log where action = 'support.grant'`,
        )
      ).rows,
    }))
    expect(grants).toEqual([{ days: 7, granted_by_owner: true }])
    expect(audit[0]?.data).toMatchObject({ days: 7, at_signup: true })
    const detail = await ops.app.inject({ method: 'GET', url: `/op/v1/shops/${tenantId}`, headers })
    expect(detail.json<{ support: { active_until: string | null } }>().support.active_until).not.toBeNull()
  })
})

describe('resend, change email, cancel', () => {
  it('resend issues a new link, revokes the old one and emails again', async () => {
    const input = prefilled('pf-resend')
    const first = await create(input)
    const res = await opPost(`/invites/${first.id}/resend`)
    expect(res.statusCode, res.body).toBe(201)
    const second = res.json<Issued>()
    expect(second.id).not.toBe(first.id)
    expect(second.trial_days).toBe(90)
    expect((await readInvite(first.token)).statusCode).toBe(400)
    expect((await signup(first.token)).statusCode).toBe(400)
    expect((await readInvite(tokenOf(second.link))).json()).toMatchObject({ owner_email: input.owner_email })
    expect((await outboxTo(input.owner_email)).rows).toHaveLength(2)
    // The old one is closed now.
    expect((await opPost(`/invites/${first.id}/resend`)).statusCode).toBe(409)
    const copied = await owner.query(`select promoter_name, owner_phone from signup_invites where id = $1`, [
      second.id,
    ])
    expect(copied.rows[0]).toEqual({ promoter_name: 'Budi (Pasar Santa)', owner_phone: '081234567890' })
  })

  it('change email sends the new link to the new address only, and the old link stops working', async () => {
    const input = prefilled('pf-email')
    const first = await create(input)
    const fixed = uniqueEmail('pf-email-fixed')
    const res = await opPost(`/invites/${first.id}/email`, { owner_email: fixed })
    expect(res.statusCode, res.body).toBe(201)
    const second = res.json<Issued>()
    expect(second.emailed_to).toBe(fixed)
    expect((await readInvite(first.token)).statusCode).toBe(400)
    expect((await outboxTo(fixed)).rows).toHaveLength(1)
    expect((await outboxTo(input.owner_email)).rows).toHaveLength(1)
    expect((await signup(tokenOf(second.link), { email: input.owner_email })).statusCode).toBe(201)
    expect(await tenantOfEmail(fixed)).not.toBeNull()
  })

  it('an expired invite can be sent again; used, cancelled and plain ones cannot', async () => {
    const expired = await create(prefilled('pf-expired'))
    await owner.query(`update signup_invites set expires_at = now() - interval '1 minute' where id = $1`, [
      expired.id,
    ])
    expect((await readInvite(expired.token)).statusCode).toBe(400)
    expect((await opPost(`/invites/${expired.id}/resend`)).statusCode).toBe(201)

    const used = await create(prefilled('pf-used'))
    expect((await signup(used.token)).statusCode).toBe(201)
    expect((await opPost(`/invites/${used.id}/resend`)).statusCode).toBe(409)

    const cancelled = await create(prefilled('pf-cancel'))
    expect((await opPost(`/invites/${cancelled.id}/revoke`)).statusCode).toBe(200)
    expect(
      (await opPost(`/invites/${cancelled.id}/email`, { owner_email: uniqueEmail('x') })).statusCode,
    ).toBe(409)
    expect((await readInvite(cancelled.token)).statusCode).toBe(400)

    const plain = await create({})
    const res = await opPost(`/invites/${plain.id}/resend`)
    expect(res.statusCode).toBe(409)
    expect(res.json()).toMatchObject({ error: { details: { reason: 'not_prefilled' } } })
  })
})

describe('the invite email in Mailpit', () => {
  it('arrives with the link', async () => {
    const input = prefilled('pf-mailpit')
    const invite = await create(input)
    const send = smtpSender(env('SMTP_URL'))
    for (let i = 0; i < 50; i++) {
      const r = await processBatch(workerDb, send, { from: 'ZuruPOS <no-reply@zurupos.local>' })
      if (r.sent + r.retried + r.failed === 0) break
    }
    const res = await fetch(
      `${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${input.owner_email}"`)}`,
    )
    const found = (await res.json()) as { messages: { ID: string; Subject: string }[] }
    expect(found.messages.map((m) => m.Subject)).toEqual([`[ZuruPOS] Undangan untuk ${input.shop_name}`])
    const message = (await (await fetch(`${MAILPIT}/api/v1/message/${found.messages[0]?.ID}`)).json()) as {
      Text: string
    }
    expect(message.Text).toContain(invite.link)
  })
})

// Undangan (SPEC §19.6, §19.8): an invite link signs up one shop even while
// public signup is off, with the invite's trial length and promoter. A used,
// expired or revoked invite is refused like an unknown one.
import { randomUUID } from 'node:crypto'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { BROWSER, createTestApp, uniqueEmail, type TestApp } from '../support/app.js'
import { ownerPool, shopDay } from '../support/billing.js'
import { createOpsApp, makeOperator, opLogin, type OpsApp } from '../support/operator.js'

let ops: OpsApp
let closed: TestApp
let headers: Record<string, string>
const owner = ownerPool()

beforeAll(async () => {
  ops = await createOpsApp()
  closed = await createTestApp({ signupEnabled: false })
  headers = await opLogin(ops.app, await makeOperator(owner, ops.config))
})
afterAll(async () => {
  await ops.close()
  await closed.close()
  await owner.end()
})

type Created = { id: string; trial_days: number; expires_at: string; link: string }
const createInvite = async (payload: object = {}) => {
  const res = await ops.app.inject({ method: 'POST', url: '/op/v1/invites', headers, payload })
  expect(res.statusCode, res.body).toBe(201)
  const invite = res.json<Created>()
  return { ...invite, token: new URL(invite.link).searchParams.get('undangan') ?? '' }
}
const signup = (invite?: string, label = 'inv', email = uniqueEmail(label)) =>
  closed.app.inject({
    method: 'POST',
    url: '/v1/auth/signup',
    headers: BROWSER,
    payload: {
      shop_name: `ZZMARK-${label} shop`,
      name: 'Pemilik',
      email,
      password: 'kopi-susu-aren-2026',
      pin: '2580',
      ...(invite === undefined ? {} : { invite }),
    },
  })
// As the operator, who sees owners and subscriptions of every shop.
const tenantOf = async (email: string) =>
  (await ops.db.selectFrom('users').select('tenant_id').where('email', '=', email).executeTakeFirst())
    ?.tenant_id ?? ''

describe('invites', () => {
  it('creates a single-use link on the dashboard, 14 days by default, 7 days to use it', async () => {
    const invite = await createInvite({ note: 'Kopi Senja, ketemu di pameran' })
    expect(invite.link).toMatch(/^https:\/\/app\.zurupos\.test\/signup\?undangan=[A-Za-z0-9_-]{43}$/)
    expect(invite.trial_days).toBe(14)
    const days = (Date.parse(invite.expires_at) - Date.now()) / 86_400_000
    expect(days).toBeGreaterThan(6.9)
    expect(days).toBeLessThanOrEqual(7)
    const { rows } = await owner.query<{ token_hash: Buffer }>(
      `select token_hash from signup_invites where id = $1`,
      [invite.id],
    )
    expect(rows[0]?.token_hash).toHaveLength(32)
    expect(JSON.stringify(rows)).not.toContain(invite.token)
    const log = await owner.query<{ data: unknown }>(
      `select data from operator_log where data->>'invite_id' = $1`,
      [invite.id],
    )
    expect(log.rows[0]?.data).toMatchObject({ trial_days: 14, note: 'Kopi Senja, ketemu di pameran' })
    const list = (await ops.app.inject({ method: 'GET', url: '/op/v1/invites', headers })).json<{
      invites: { id: string }[]
    }>()
    expect(list.invites.map((i) => i.id)).toContain(invite.id)
  })

  it('rejects trial lengths outside 1–90 days (§20.7)', async () => {
    for (const trial_days of [0, 91]) {
      const res = await ops.app.inject({
        method: 'POST',
        url: '/op/v1/invites',
        headers,
        payload: { trial_days },
      })
      expect(res.statusCode).toBe(400)
    }
  })

  it('signs a shop up while public signup is off, with the invite’s trial and promoter, once', async () => {
    expect((await signup()).statusCode).toBe(404)
    const invite = await createInvite({ trial_days: 30 })
    const promoter = randomUUID()
    await owner.query(`update signup_invites set promoter_id = $2 where id = $1`, [invite.id, promoter])
    const email = uniqueEmail('inv-ok')
    const res = await signup(invite.token, 'inv-ok', email)
    expect(res.statusCode, res.body).toBe(201)
    const tenantId = await tenantOf(email.toLowerCase())
    const row = await ops.db
      .selectFrom('subscriptions')
      .select([sql<string>`trial_ends_at::text`.as('trial_ends_at'), 'promoter_id'])
      .where('tenant_id', '=', tenantId)
      .executeTakeFirst()
    expect(row).toEqual({ trial_ends_at: await shopDay(owner, tenantId, 30), promoter_id: promoter })
    const used = await owner.query(`select used_at, used_by_tenant_id from signup_invites where id = $1`, [
      invite.id,
    ])
    expect(used.rows[0]).toMatchObject({ used_by_tenant_id: tenantId })
    // Reused.
    const again = await signup(invite.token, 'inv-again')
    expect(again.statusCode).toBe(400)
    expect(again.json()).toMatchObject({ error: { details: { field: 'invite', problem: 'invite_invalid' } } })
  })

  it('refuses an expired, a revoked and an unknown invite the same way', async () => {
    const expired = await createInvite()
    await owner.query(`update signup_invites set expires_at = now() - interval '1 minute' where id = $1`, [
      expired.id,
    ])
    const revoked = await createInvite()
    const rv = await ops.app.inject({ method: 'POST', url: `/op/v1/invites/${revoked.id}/revoke`, headers })
    expect(rv.statusCode).toBe(200)
    expect(
      (await ops.app.inject({ method: 'POST', url: `/op/v1/invites/${revoked.id}/revoke`, headers }))
        .statusCode,
    ).toBe(409)
    for (const token of [expired.token, revoked.token, 'A'.repeat(43)]) {
      const res = await signup(token, 'inv-no')
      expect(res.statusCode).toBe(400)
      expect(res.json()).toMatchObject({ error: { details: { problem: 'invite_invalid' } } })
    }
    expect((await signup('not a token', 'inv-bad')).statusCode).toBe(400)
  })
})

// SPEC §19.5, §19.8 (B3): operator sign-in with password and TOTP, sessions,
// CSRF, and the wall between the operator API and the tenant API.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { hashToken } from '../../src/auth/tokens.js'
import { OPERATOR_COOKIE } from '../../src/operator/session.js'
import { codeAt, stepAt } from '../../src/operator/totp.js'
import { createTestApp, headersFor, type TestApp } from '../support/app.js'
import { ownerPool } from '../support/billing.js'
import { kopiShop, type KopiShop } from '../support/kopi.js'
import {
  createOpsApp,
  makeOperator,
  opLogin,
  opLoginRaw,
  OPS_HEADERS,
  type OpsApp,
} from '../support/operator.js'

let ops: OpsApp
let t: TestApp
let shop: KopiShop
const owner = ownerPool()

beforeAll(async () => {
  ops = await createOpsApp()
  t = await createTestApp()
  shop = await kopiShop(t.app, 'ops-auth')
})
afterAll(async () => {
  await ops.close()
  await t.close()
  await owner.end()
})

const OPERATOR_ROUTES: [string, string][] = [
  ['GET', '/op/v1/auth/me'],
  ['POST', '/op/v1/auth/logout'],
  ['GET', '/op/v1/summary'],
  ['GET', '/op/v1/shops'],
  ['GET', `/op/v1/shops/00000000-0000-4000-8000-000000000000`],
  ['POST', `/op/v1/shops/00000000-0000-4000-8000-000000000000/pause`],
  ['POST', `/op/v1/shops/00000000-0000-4000-8000-000000000000/record-payment`],
  ['GET', '/op/v1/claims'],
  ['GET', '/op/v1/claims/00000000-0000-4000-8000-000000000000/proof'],
  ['POST', '/op/v1/claims/00000000-0000-4000-8000-000000000000/reject'],
  ['GET', '/op/v1/invites'],
  ['POST', '/op/v1/invites'],
]

describe('sign-in', () => {
  it('needs the password and a current code, and gives a strict, httpOnly cookie', async () => {
    const op = await makeOperator(owner, ops.config)
    const res = await opLoginRaw(ops.app, op)
    expect(res.statusCode).toBe(204)
    const cookie = res.cookies.find((c) => c.name === OPERATOR_COOKIE)
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Strict', path: '/', maxAge: 12 * 3600 })
    const me = await ops.app.inject({
      method: 'GET',
      url: '/op/v1/auth/me',
      headers: { cookie: `${OPERATOR_COOKIE}=${cookie?.value ?? ''}` },
    })
    expect(me.json()).toEqual({ email: op.email })
  })

  it('one answer for a wrong password, a wrong code and an unknown email', async () => {
    const op = await makeOperator(owner, ops.config)
    const step = stepAt(Date.now())
    const wrongCode = codeAt(op.secret, step + 5)
    const bodies = await Promise.all([
      opLoginRaw(ops.app, { ...op, password: 'not-the-password-1' }),
      opLoginRaw(ops.app, op, wrongCode),
      opLoginRaw(ops.app, { ...op, email: 'nobody@zurupos.test' }),
    ])
    expect(bodies.map((r) => r.statusCode)).toEqual([401, 401, 401])
    expect(new Set(bodies.map((r) => r.json<{ error: { message: string } }>().error.message)).size).toBe(1)
  })

  it('a code works once (replay refused)', async () => {
    const op = await makeOperator(owner, ops.config)
    const code = codeAt(op.secret, stepAt(Date.now()))
    expect((await opLoginRaw(ops.app, op, code)).statusCode).toBe(204)
    expect((await opLoginRaw(ops.app, op, code)).statusCode).toBe(401)
    // An earlier step is no good either once a later one was used.
    expect((await opLoginRaw(ops.app, op, codeAt(op.secret, stepAt(Date.now()) - 1))).statusCode).toBe(401)
  })

  it('an inactive operator cannot sign in, and their session stops working', async () => {
    const op = await makeOperator(owner, ops.config)
    const headers = await opLogin(ops.app, op)
    await owner.query('update operators set is_active = false where email = $1', [op.email])
    expect((await ops.app.inject({ method: 'GET', url: '/op/v1/summary', headers })).statusCode).toBe(401)
  })

  it('is rate-limited per email', async () => {
    const op = await makeOperator(owner, ops.config)
    const codes = []
    for (let i = 0; i < 6; i++)
      codes.push((await opLoginRaw(ops.app, { ...op, password: `wrong-password-${i}` })).statusCode)
    expect(codes).toEqual([401, 401, 401, 401, 401, 429])
  })
})

describe('sessions', () => {
  it('expire after 12 hours and end at logout', async () => {
    const op = await makeOperator(owner, ops.config)
    const headers = await opLogin(ops.app, op)
    const get = () => ops.app.inject({ method: 'GET', url: '/op/v1/summary', headers })
    expect((await get()).statusCode).toBe(200)
    const token = headers.cookie?.split('=')[1] ?? ''
    await owner.query(
      `update operator_sessions set expires_at = now() - interval '1 second' where token_hash = $1`,
      [hashToken(token)],
    )
    expect((await get()).statusCode).toBe(401)

    const again = await opLogin(ops.app, await makeOperator(owner, ops.config))
    expect(
      (await ops.app.inject({ method: 'POST', url: '/op/v1/auth/logout', headers: again })).statusCode,
    ).toBe(204)
    expect((await ops.app.inject({ method: 'GET', url: '/op/v1/summary', headers: again })).statusCode).toBe(
      401,
    )
  })

  it('unsafe requests need the console header and its origin', async () => {
    const headers = await opLogin(ops.app, await makeOperator(owner, ops.config))
    const post = (h: Record<string, string>) =>
      ops.app.inject({ method: 'POST', url: '/op/v1/invites', headers: h, payload: {} })
    expect((await post({ cookie: headers.cookie ?? '' })).statusCode).toBe(403)
    expect((await post({ ...headers, origin: 'https://evil.test' })).statusCode).toBe(403)
    expect((await post(headers)).statusCode).toBe(201)
  })

  it('pages say noindex', async () => {
    const res = await ops.app.inject({ method: 'GET', url: '/op/healthz' })
    expect(res.headers['x-robots-tag']).toBe('noindex, nofollow')
  })
})

describe('the wall between the operator API and the tenant API (§19.5)', () => {
  it.each(OPERATOR_ROUTES)('%s %s rejects every tenant credential', async (method, url) => {
    for (const headers of [
      headersFor(shop.as.owner),
      headersFor(shop.as.cashier),
      headersFor(shop.as.manager),
    ]) {
      const res = await ops.app.inject({
        method: method as 'GET',
        url,
        headers: { ...headers, ...OPS_HEADERS },
        payload: method === 'POST' ? {} : undefined,
      })
      expect(res.statusCode, `${method} ${url}`).toBe(401)
    }
  })

  it('every tenant route treats an operator session like no credential at all', async () => {
    const headers = await opLogin(ops.app, await makeOperator(owner, ops.config))
    const token = headers.cookie?.split('=')[1] ?? ''
    const doc = (t.app.swagger() as { paths: Record<string, Record<string, unknown>> }).paths
    let checked = 0
    for (const [path, methods] of Object.entries(doc)) {
      const url = path.replace(/\{[^}]+\}/g, '00000000-0000-4000-8000-000000000000')
      for (const method of Object.keys(methods)) {
        const m = method.toUpperCase() as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
        const base = { 'x-requested-with': 'zuru' }
        const none = await t.app.inject({
          method: m,
          url,
          headers: base,
          payload: m === 'GET' ? undefined : {},
        })
        for (const cred of [
          { cookie: `zuru_session=${token}` },
          { cookie: `${OPERATOR_COOKIE}=${token}` },
          { authorization: `Bearer ${token}` },
          { 'x-device-token': token },
        ]) {
          const res = await t.app.inject({
            method: m,
            url,
            headers: { ...base, ...cred },
            payload: m === 'GET' ? undefined : {},
          })
          expect(res.statusCode, `${method} ${path}`).toBe(none.statusCode)
        }
        checked++
      }
    }
    expect(checked).toBeGreaterThan(50)
  })
})

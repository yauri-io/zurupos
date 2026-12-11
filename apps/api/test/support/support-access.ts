// Support access under test (SPEC §20.2–§20.4): the owner grants through the
// API; a handoff is written as zuru_operator, the way the operator API does it;
// the dashboard spends it at POST /v1/auth/support.
import { randomBytes, randomUUID } from 'node:crypto'
import type { LightMyRequestResponse } from 'fastify'
import type pg from 'pg'
import { generateToken } from '../../src/auth/tokens.js'
import type { App } from '../../src/http/types.js'
import { BROWSER, expectStatus, headersFor, sessionCookie, type Creds, type Shop } from './app.js'

export type SupportOperator = { id: string; name: string }

// An operators row, as the CLI makes it (owner role). Its TOTP secret is never used here.
export const makeSupportOperator = async (owner: pg.Pool, name: string): Promise<SupportOperator> => {
  const { rows } = await owner.query<{ id: string }>(
    `insert into operators (email, name, password_hash, totp_secret_enc) values ($1, $2, 'x', $3) returning id`,
    [`op-${randomUUID().slice(0, 8)}@zurupos.test`, name, randomBytes(48)],
  )
  const id = rows[0]?.id
  if (!id) throw new Error('no operator')
  return { id, name }
}

export const ownerHeaders = (shop: Shop) => headersFor({ kind: 'dashboard', cookie: shop.ownerCookie })

export const supportCall = (
  app: App,
  shop: Shop,
  path: 'grant' | 'extend' | 'revoke' | '',
  body?: Record<string, unknown>,
) =>
  app.inject({
    method: path === '' ? 'GET' : 'POST',
    url: `/v1/support-access${path === '' ? '' : `/${path}`}`,
    headers: ownerHeaders(shop),
    ...(body ? { payload: body } : {}),
  })

export const grantSupport = async (app: App, shop: Shop, days = 1) =>
  expectStatus(await supportCall(app, shop, 'grant', { days }), 200)

// A handoff row as the operator API writes it, as zuru_operator.
export const makeHandoff = async (
  op: pg.Pool,
  tenantId: string,
  operator: SupportOperator,
  seconds = 60,
): Promise<string> => {
  const { token, hash } = generateToken()
  await op.query(
    `insert into support_handoffs (token_hash, tenant_id, operator_id, operator_name, expires_at)
     values ($1, $2, $3, $4, now() + make_interval(secs => $5))`,
    [hash, tenantId, operator.id, operator.name, seconds],
  )
  return token
}

export const enterSupportRaw = (app: App, token: string): Promise<LightMyRequestResponse> =>
  app.inject({ method: 'POST', url: '/v1/auth/support', headers: BROWSER, payload: { token } })

// Grant (unless already on), hand off and enter: the support session's credentials.
export const openSupport = async (
  app: App,
  op: pg.Pool,
  shop: Shop,
  operator: SupportOperator,
  opts: { grant?: boolean } = {},
): Promise<Creds> => {
  if (opts.grant !== false) await grantSupport(app, shop)
  const token = await makeHandoff(op, shop.tenantId, operator)
  return { kind: 'dashboard', cookie: sessionCookie(expectStatus(await enterSupportRaw(app, token), 204)) }
}

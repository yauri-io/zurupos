// The operator API under test (SPEC §19.8, B3): its own app and pool as
// zuru_operator, and operators created the way the CLI does (as the owner role).
import { randomUUID } from 'node:crypto'
import type { Kysely } from 'kysely'
import type pg from 'pg'
import { hashSecret } from '../../src/auth/secrets.js'
import { createDb } from '../../src/db/kysely.js'
import type { DB } from '../../src/db/types.js'
import type { App } from '../../src/http/types.js'
import { buildOperatorApp } from '../../src/operator/app.js'
import { loadOperatorConfig, type OperatorConfig } from '../../src/operator/config.js'
import { seal } from '../../src/operator/secret-box.js'
import { OPERATOR_COOKIE } from '../../src/operator/session.js'
import { codeAt, newTotpSecret, stepAt } from '../../src/operator/totp.js'
import { TEST_MEDIA_DIR, TEST_PRIVATE_MEDIA_DIR } from '../helpers.js'
import { ignoreIdleError } from './pg.js'

export const OPS_ORIGIN = 'https://ops.zurupos.test'

export const testOperatorConfig = (): OperatorConfig =>
  loadOperatorConfig({
    ...process.env,
    NODE_ENV: 'test',
    OPERATOR_DATABASE_URL: process.env['TEST_OPERATOR_DATABASE_URL'],
    OPERATOR_ORIGIN: OPS_ORIGIN,
    COOKIE_SECURE: 'false',
    DASHBOARD_URL: 'https://app.zurupos.test',
    MEDIA_DRIVER: 'local',
    MEDIA_LOCAL_DIR: TEST_MEDIA_DIR,
    MEDIA_PRIVATE_DRIVER: 'local',
    MEDIA_PRIVATE_LOCAL_DIR: TEST_PRIVATE_MEDIA_DIR,
  })

export type OpsApp = { app: App; db: Kysely<DB>; config: OperatorConfig; close: () => Promise<void> }

export const createOpsApp = async (): Promise<OpsApp> => {
  const config = testOperatorConfig()
  const db = createDb(config.databaseUrl, 4, ignoreIdleError)
  // Many sign-ins from one test IP; the per-email limit stays as in production.
  const app = await buildOperatorApp({ config, db, loginLimits: { ip: 10_000, email: 5 } })
  return {
    app,
    db,
    config,
    close: async () => {
      await app.close()
      await db.destroy()
    },
  }
}

export type Operator = { email: string; password: string; secret: Buffer }

// As the CLI does it (operators are owner-managed).
export const makeOperator = async (owner: pg.Pool, config: OperatorConfig): Promise<Operator> => {
  const op = {
    email: `op-${randomUUID().slice(0, 8)}@zurupos.test`,
    password: 'operator-pass-2026',
    secret: newTotpSecret(),
  }
  await owner.query(`insert into operators (email, password_hash, totp_secret_enc) values ($1, $2, $3)`, [
    op.email,
    await hashSecret(op.password),
    seal(config.totpKey, op.secret),
  ])
  return op
}

export const OPS_HEADERS = { 'x-requested-with': 'zuru-ops', origin: OPS_ORIGIN }

export const opLoginRaw = (app: App, op: Operator, code = codeAt(op.secret, stepAt(Date.now()))) =>
  app.inject({
    method: 'POST',
    url: '/op/v1/auth/login',
    headers: OPS_HEADERS,
    payload: { email: op.email, password: op.password, code },
  })

// Signs in and returns the headers for later requests.
export const opLogin = async (app: App, op: Operator): Promise<Record<string, string>> => {
  const res = await opLoginRaw(app, op)
  if (res.statusCode !== 204) throw new Error(`operator login failed: ${res.statusCode} ${res.body}`)
  const cookie = res.cookies.find((c) => c.name === OPERATOR_COOKIE)
  if (!cookie) throw new Error('no operator cookie')
  return { ...OPS_HEADERS, cookie: `${OPERATOR_COOKIE}=${cookie.value}` }
}

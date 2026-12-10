// The operator API's configuration (SPEC §19.8, B3). Its own process, port and
// database role (zuru_operator); documented in .env.example.
import {
  baseUrl,
  bool,
  int,
  loadBilling,
  loadMedia,
  loadPrivateMedia,
  optional,
  required,
  type BillingConfig,
  type Env,
  type PrivateMediaConfig,
} from '../config/env.js'

export type OperatorConfig = {
  nodeEnv: string
  logLevel: string
  version: string
  host: string
  port: number
  databaseUrl: string
  databasePoolMax: number
  // https://ops.zurupos.com: unsafe requests must come from here.
  origin: string
  cookieSecure: boolean
  trustProxy: boolean
  // 32 bytes (base64) that encrypt the operators' TOTP secrets.
  totpKey: Buffer
  // Where the daily and weekly digests go; none when unset.
  digestEmail: string | null
  // The owners' dashboard, for links in their emails.
  dashboardUrl: string
  billing: BillingConfig & { entityName: string; entityAddress: string | null }
  privateMedia: PrivateMediaConfig
  jobPollMs: number
}

export const loadTotpKey = (env: Env): Buffer => {
  const key = Buffer.from(required(env, 'OPERATOR_TOTP_KEY'), 'base64')
  if (key.length !== 32)
    throw new Error('OPERATOR_TOTP_KEY must be 32 random bytes in base64 (openssl rand -base64 32)')
  return key
}

export const loadOperatorConfig = (env: Env = process.env): OperatorConfig => ({
  nodeEnv: optional(env, 'NODE_ENV', 'development'),
  logLevel: optional(env, 'LOG_LEVEL', 'info'),
  version: optional(env, 'ZURU_VERSION', 'dev'),
  host: optional(env, 'API_HOST', '0.0.0.0'),
  port: int(env, 'OPERATOR_PORT', 4100),
  databaseUrl: required(env, 'OPERATOR_DATABASE_URL'),
  databasePoolMax: int(env, 'DATABASE_POOL_MAX', 10),
  origin: baseUrl(env, 'OPERATOR_ORIGIN'),
  cookieSecure: bool(env, 'COOKIE_SECURE', true),
  trustProxy: bool(env, 'TRUST_PROXY', false),
  totpKey: loadTotpKey(env),
  digestEmail: env['OPERATOR_EMAIL']?.trim() || null,
  dashboardUrl: baseUrl(env, 'DASHBOARD_URL'),
  billing: {
    ...loadBilling(env),
    // The kuitansi's issuer (D-094): the legal entity once it exists.
    entityName: optional(env, 'BILLING_ENTITY_NAME', 'ZuruPOS'),
    entityAddress: env['BILLING_ENTITY_ADDRESS']?.trim() || null,
  },
  privateMedia: loadPrivateMedia(env, loadMedia(env)),
  jobPollMs: int(env, 'OPERATOR_JOB_POLL_MS', 300_000),
})

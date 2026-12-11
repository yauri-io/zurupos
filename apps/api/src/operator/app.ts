// The operator API (SPEC §19.8, B3): its own Fastify app, port and database
// role (zuru_operator), served under /op on ops.zurupos.com. Nothing here is
// reachable from the tenant API, and a tenant credential means nothing here.
import { randomUUID } from 'node:crypto'
import cookie from '@fastify/cookie'
import helmet from '@fastify/helmet'
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox'
import Fastify from 'fastify'
import type { Kysely } from 'kysely'
import type { DB } from '../db/types.js'
import { errorHandler, notFoundHandler } from '../http/error-handler.js'
import { apiError } from '../http/errors.js'
import { createLimiter } from '../http/rate-limit.js'
import type { App } from '../http/types.js'
import { createPrivateStore } from '../media/create-private-store.js'
import type { PrivateStore } from '../media/private-store.js'
import type { OperatorConfig } from './config.js'
import './context.js'
import { operatorAuthRoutes } from './modules/auth/routes.js'
import { claimRoutes } from './modules/claims/routes.js'
import { inviteRoutes } from './modules/invites/routes.js'
import { shopRoutes } from './modules/shops/routes.js'
import { summaryRoutes } from './modules/summary/routes.js'
import { supportRoutes } from './modules/support/routes.js'
import { findSession, OPERATOR_COOKIE } from './session.js'

export type OperatorDeps = {
  config: OperatorConfig
  db: Kysely<DB>
  privateMedia?: PrivateStore
  // Sign-in attempts per 15 minutes, per IP and per email.
  loginLimits?: { ip: number; email: number }
}

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
const MINUTE = 60_000

export const buildOperatorApp = async ({
  config,
  db,
  privateMedia = createPrivateStore(config.privateMedia),
  loginLimits = { ip: 10, email: 5 },
}: OperatorDeps): Promise<App> => {
  const app = Fastify({
    logger:
      config.nodeEnv === 'test'
        ? false
        : { level: config.logLevel, redact: ['req.headers.cookie', 'res.headers["set-cookie"]'] },
    trustProxy: config.trustProxy,
    genReqId: () => randomUUID(),
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false, allErrors: false } },
  }).withTypeProvider<TypeBoxTypeProvider>()

  app.setErrorHandler(errorHandler)
  app.setNotFoundHandler(notFoundHandler)
  await app.register(helmet, { hsts: config.nodeEnv === 'production', contentSecurityPolicy: false })
  await app.register(cookie)
  app.decorateRequest('operator', null)
  app.addHook('onSend', async (request, reply) => {
    reply.header('x-request-id', request.id)
    reply.header('x-robots-tag', 'noindex, nofollow')
    reply.header('cache-control', reply.getHeader('cache-control') ?? 'no-store')
  })

  // CSRF: unsafe requests carry the console's header and, when the browser
  // sends an Origin, it is the console's own (the cookie is SameSite=Strict too).
  app.addHook('onRequest', async (request) => {
    if (!UNSAFE.has(request.method)) return
    const origin = request.headers.origin
    if (
      request.headers['x-requested-with'] !== 'zuru-ops' ||
      (origin !== undefined && origin !== config.origin)
    ) {
      throw apiError('FORBIDDEN', { reason: 'csrf' })
    }
  })

  // Every route needs a signed-in operator unless it says opAuth: 'public'.
  // onRequest, so nothing (not even body validation) answers a stranger.
  app.addHook('onRequest', async (request) => {
    if (request.routeOptions.config.opAuth === 'public' || request.routeOptions.url === undefined) return
    const session = await findSession(db, request.cookies[OPERATOR_COOKIE])
    if (!session) throw apiError('UNAUTHENTICATED')
    request.operator = session
  })

  app.get('/op/healthz', { config: { opAuth: 'public' } }, async () => ({
    ok: true,
    version: config.version,
  }))

  await app.register(
    async (v1) => {
      await v1.register(operatorAuthRoutes, {
        db,
        totpKey: config.totpKey,
        cookieSecure: config.cookieSecure,
        byIp: createLimiter({ max: loginLimits.ip, windowMs: 15 * MINUTE }),
        byEmail: createLimiter({ max: loginLimits.email, windowMs: 15 * MINUTE }),
      })
      await v1.register(summaryRoutes, { db })
      await v1.register(shopRoutes, { db, config })
      await v1.register(claimRoutes, { db, config, privateMedia })
      await v1.register(inviteRoutes, { db, config })
      await v1.register(supportRoutes, { db, config })
    },
    { prefix: '/op/v1' },
  )
  return app
}

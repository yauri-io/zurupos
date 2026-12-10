import type { Kysely } from 'kysely'
import type { DB } from '../../../db/types.js'
import { apiError } from '../../../http/errors.js'
import type { Limiter } from '../../../http/rate-limit.js'
import type { App } from '../../../http/types.js'
import { requireOperator } from '../../context.js'
import { clearOperatorCookie, revokeSession, setOperatorCookie } from '../../session.js'
import { LoginBody, MeResponse } from './schemas.js'
import * as service from './service.js'

const tags = ['operator']

export const operatorAuthRoutes = async (
  app: App,
  opts: { db: Kysely<DB>; totpKey: Buffer; cookieSecure: boolean; byIp: Limiter; byEmail: Limiter },
) => {
  app.post(
    '/auth/login',
    { config: { opAuth: 'public' }, schema: { tags, body: LoginBody } },
    async (request, reply) => {
      const email = request.body.email.trim().toLowerCase()
      if (!opts.byIp.hit(request.ip) || !opts.byEmail.hit(email)) throw apiError('RATE_LIMITED')
      const token = await service.login(opts.db, opts.totpKey, request.body)
      setOperatorCookie(reply, opts.cookieSecure, token)
      return reply.status(204).send()
    },
  )

  app.post('/auth/logout', { schema: { tags } }, async (request, reply) => {
    await revokeSession(opts.db, requireOperator(request).sessionId)
    clearOperatorCookie(reply, opts.cookieSecure)
    return reply.status(204).send()
  })

  app.get('/auth/me', { schema: { tags, response: { 200: MeResponse } } }, async (request) => ({
    email: requireOperator(request).email,
  }))
}

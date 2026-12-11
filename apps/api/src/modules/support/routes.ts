// Pengaturan → Akses bantuan Zuru (SPEC §20.2, §20.5): the owner only.
import { requireAuth } from '../../http/require-auth.js'
import type { App } from '../../http/types.js'
import { ExtendBody, GrantBody, SupportAccessResponse } from './schemas.js'
import * as service from './service.js'

const MANAGE = { auth: 'user', permission: 'support.manage' } as const
const tags = ['support']

export const supportRoutes = async (app: App) => {
  app.get(
    '/support-access',
    { config: MANAGE, schema: { tags, response: { 200: SupportAccessResponse } } },
    async (request) =>
      request.tenantTx((trx) => service.supportAccess(trx, requireAuth(request.auth).tenantId)),
  )

  app.post(
    '/support-access/grant',
    { config: MANAGE, schema: { tags, body: GrantBody, response: { 200: SupportAccessResponse } } },
    async (request) =>
      request.tenantTx((trx) => service.grant(trx, requireAuth(request.auth), request.body.days)),
  )

  app.post(
    '/support-access/extend',
    { config: MANAGE, schema: { tags, body: ExtendBody, response: { 200: SupportAccessResponse } } },
    async (request) =>
      request.tenantTx((trx) => service.extend(trx, requireAuth(request.auth), request.body.days)),
  )

  app.post(
    '/support-access/revoke',
    { config: MANAGE, schema: { tags, response: { 200: SupportAccessResponse } } },
    async (request) => request.tenantTx((trx) => service.revoke(trx, requireAuth(request.auth))),
  )
}

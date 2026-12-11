// The owner's change history (SPEC §4.1, §20.3): every audited change, with
// Zuru support's work marked by operator.
import { requireAuth } from '../../http/require-auth.js'
import type { App } from '../../http/types.js'
import { AuditQuery, AuditResponse } from './schemas.js'
import { listAudit } from './service.js'

export const auditRoutes = async (app: App) => {
  app.get(
    '/audit',
    {
      config: { auth: 'user', permission: 'audit.view' },
      schema: { tags: ['audit'], querystring: AuditQuery, response: { 200: AuditResponse } },
    },
    async (request) => request.tenantTx((trx) => listAudit(trx, requireAuth(request.auth), request.query)),
  )
}

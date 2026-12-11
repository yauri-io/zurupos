import type { AuthContext } from '../../auth/context.js'
import { isRole } from '../../auth/permissions.js'
import { decodeCursor, encodeCursor, pageLimit } from '../../http/cursor.js'
import type { Tx } from '../../db/with-tenant.js'
import { iso } from '../../http/serialize.js'
import * as q from './queries.js'

const asObject = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {}

export const listAudit = async (trx: Tx, auth: AuthContext, query: { cursor?: string; limit?: string }) => {
  const limit = pageLimit(query.limit)
  const rows = await q.auditPage(trx, auth.tenantId, decodeCursor(query.cursor), limit)
  const page = rows.slice(0, limit)
  const last = page[page.length - 1]
  return {
    entries: page.map((r) => {
      const { support, ...data } = asObject(r.data)
      const operator = asObject(support)['operator_name']
      return {
        id: r.id,
        action: r.action,
        entity_type: r.entity_type,
        entity_id: r.entity_id,
        data,
        actor: { id: r.actor_id, name: r.actor_name, role: isRole(r.actor_role) ? r.actor_role : 'support' },
        support_operator: typeof operator === 'string' ? operator : null,
        created_at: iso(r.created_at),
      }
    }),
    next_cursor:
      rows.length > limit && last ? encodeCursor({ createdAt: last.cursor_at, id: last.id }) : null,
  }
}

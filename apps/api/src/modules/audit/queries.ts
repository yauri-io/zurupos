import { sql } from 'kysely'
import { cursorTimestamp, type Cursor } from '../../http/cursor.js'
import type { Tx } from '../../db/with-tenant.js'

// The owner's change history (SPEC §4.1 audit list, §20.3), newest first.
export const auditPage = (trx: Tx, tenantId: string, cursor: Cursor | null, limit: number) => {
  let query = trx
    .selectFrom('audit_log as a')
    .innerJoin('users as u', (j) =>
      j.onRef('u.tenant_id', '=', 'a.tenant_id').onRef('u.id', '=', 'a.actor_user_id'),
    )
    .select([
      'a.id',
      'a.action',
      'a.entity_type',
      'a.entity_id',
      'a.data',
      'a.created_at',
      cursorTimestamp('a.created_at').as('cursor_at'),
      'u.id as actor_id',
      'u.name as actor_name',
      'u.role as actor_role',
    ])
    .where('a.tenant_id', '=', tenantId)
  if (cursor) {
    query = query.where(
      sql<boolean>`(a.created_at, a.id) < (${cursor.createdAt}::timestamptz, ${cursor.id}::uuid)`,
    )
  }
  return query
    .orderBy('a.created_at', 'desc')
    .orderBy('a.id', 'desc')
    .limit(limit + 1)
    .execute()
}

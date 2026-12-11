// Support access as the operator sees it (SPEC §20.5): the grant's dates only
// (zuru_operator holds SELECT on tenant_id, expires_at and revoked_at of
// support_grants), and the handoff rows it writes and cleans up.
import { sql, type Kysely, type Transaction } from 'kysely'
import type { DB } from '../../../db/types.js'

type Db = Kysely<DB> | Transaction<DB>

// The shop's grants, newest first: the console's grant history.
export const grantsOf = (db: Db, tenantId: string) =>
  db
    .selectFrom('support_grants')
    .select(['expires_at', 'revoked_at'])
    .where('tenant_id', '=', tenantId)
    .orderBy('expires_at', 'desc')
    .limit(20)
    .execute()

// When the shop's access ends, if it is on now.
export const activeUntil = async (db: Db, tenantId: string): Promise<Date | null> =>
  (
    await db
      .selectFrom('support_grants')
      .select((eb) => eb.fn.max('expires_at').as('until'))
      .where('tenant_id', '=', tenantId)
      .where('revoked_at', 'is', null)
      .where('expires_at', '>', sql<Date>`now()`)
      .executeTakeFirst()
  )?.until ?? null

export const operatorName = async (db: Db, operatorId: string) => {
  const row = await db
    .selectFrom('operators')
    .select(['name', 'email'])
    .where('id', '=', operatorId)
    .executeTakeFirstOrThrow()
  // D-106: the name the owner sees; an operator without one shows the part of
  // the email before the @.
  return (row.name?.trim() || row.email.split('@')[0] || 'Zuru').slice(0, 80)
}

export const insertHandoff = (
  db: Db,
  row: { token_hash: Buffer; tenant_id: string; operator_id: string; operator_name: string; seconds: number },
) =>
  db
    .insertInto('support_handoffs')
    .values({
      token_hash: row.token_hash,
      tenant_id: row.tenant_id,
      operator_id: row.operator_id,
      operator_name: row.operator_name,
      expires_at: sql<Date>`now() + make_interval(secs => ${row.seconds})`,
    })
    .execute()

// At most one request per shop per 24 hours (§20.2), from operator_log.
export const lastRequestSince = async (db: Db, tenantId: string) =>
  (
    await db
      .selectFrom('operator_log')
      .select('created_at')
      .where('tenant_id', '=', tenantId)
      .where('action', '=', 'support_requested')
      .where('created_at', '>', sql<Date>`now() - interval '24 hours'`)
      .orderBy('created_at', 'desc')
      .executeTakeFirst()
  )?.created_at ?? null

// Handoffs are good for 60 seconds; rows a day past that go (§20.4).
export const deleteOldHandoffs = async (db: Db) =>
  Number(
    (
      await db
        .deleteFrom('support_handoffs')
        .where('expires_at', '<', sql<Date>`now() - interval '1 day'`)
        .executeTakeFirst()
    ).numDeletedRows,
  )

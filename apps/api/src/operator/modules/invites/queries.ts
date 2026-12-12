// signup_invites is a system table the operator reads and writes in full
// (§19.5); operator_log takes the free-text notes.
import type { Insertable, Kysely, Transaction } from 'kysely'
import type { DB, JsonObject, SignupInvites } from '../../../db/types.js'

type Db = Kysely<DB> | Transaction<DB>

export const listInvites = (db: Db) =>
  db
    .selectFrom('signup_invites as i')
    .leftJoin('tenants as t', 't.id', 'i.used_by_tenant_id')
    .select([
      'i.id',
      'i.trial_days',
      'i.expires_at',
      'i.used_at',
      'i.revoked_at',
      'i.created_at',
      'i.shop_name',
      'i.owner_name',
      'i.owner_email',
      'i.owner_phone',
      'i.promoter_name',
      't.name as used_by',
    ])
    .orderBy('i.created_at', 'desc')
    .limit(200)
    .execute()

export const insertInvite = (db: Db, values: Insertable<SignupInvites>) =>
  db.insertInto('signup_invites').values(values).returning(['id', 'expires_at']).executeTakeFirstOrThrow()

export const lockInvite = (db: Db, id: string) =>
  db.selectFrom('signup_invites').selectAll().where('id', '=', id).forUpdate().executeTakeFirst()

// Only an invite nobody used or closed yet.
export const revokeInvite = (db: Db, id: string) =>
  db
    .updateTable('signup_invites')
    .set({ revoked_at: new Date() })
    .where('id', '=', id)
    .where('used_at', 'is', null)
    .where('revoked_at', 'is', null)
    .executeTakeFirst()

export const logAction = (db: Db, operatorId: string, action: string, data: JsonObject) =>
  db.insertInto('operator_log').values({ operator_id: operatorId, action, data }).execute()

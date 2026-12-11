// Support grants and support sessions of the caller's shop (SPEC §20.2–§20.4).
// Every query filters on tenant_id too (defence in depth, SPEC §3.3). Times are
// the database's now(), the same clock the session check compares against.
import { sql } from 'kysely'
import type { Tx } from '../../db/with-tenant.js'

// One grant at a time per shop: a partial unique index can't use now(), so
// grant, extend, turn off and the handoff serialise on this lock (§20.2).
export const lockShopGrants = (trx: Tx, tenantId: string) =>
  sql`select pg_advisory_xact_lock(hashtextextended(${`support_grants:${tenantId}`}, 0))`.execute(trx)

export const activeGrant = (trx: Tx, tenantId: string) =>
  trx
    .selectFrom('support_grants as g')
    .innerJoin('users as u', (j) =>
      j.onRef('u.tenant_id', '=', 'g.tenant_id').onRef('u.id', '=', 'g.granted_by_user_id'),
    )
    .select(['g.id', 'g.starts_at', 'g.expires_at', 'u.name as granted_by_name'])
    .where('g.tenant_id', '=', tenantId)
    .where('g.revoked_at', 'is', null)
    .where('g.expires_at', '>', sql<Date>`now()`)
    .orderBy('g.expires_at', 'desc')
    .executeTakeFirst()

export const insertGrant = (trx: Tx, tenantId: string, userId: string, days: number) =>
  trx
    .insertInto('support_grants')
    .values({
      tenant_id: tenantId,
      granted_by_user_id: userId,
      starts_at: sql<Date>`now()`,
      expires_at: sql<Date>`now() + make_interval(days => ${days})`,
    })
    .returning(['id', 'starts_at', 'expires_at'])
    .executeTakeFirstOrThrow()

// +days, never more than 30 days from now (§20.2).
export const extendGrant = (trx: Tx, tenantId: string, grantId: string, days: number, capDays: number) =>
  trx
    .updateTable('support_grants')
    .set({
      expires_at: sql<Date>`least(expires_at + make_interval(days => ${days}), now() + make_interval(days => ${capDays}))`,
    })
    .where('tenant_id', '=', tenantId)
    .where('id', '=', grantId)
    .returning(['id', 'starts_at', 'expires_at'])
    .executeTakeFirstOrThrow()

export const revokeGrant = (trx: Tx, tenantId: string, grantId: string, userId: string) =>
  trx
    .updateTable('support_grants')
    .set({ revoked_at: sql<Date>`now()`, revoked_by_user_id: userId })
    .where('tenant_id', '=', tenantId)
    .where('id', '=', grantId)
    .where('revoked_at', 'is', null)
    .returning(['id', 'starts_at', 'expires_at', 'revoked_at'])
    .executeTakeFirstOrThrow()

export const revokeSupportSessions = (trx: Tx, tenantId: string) =>
  trx
    .updateTable('sessions')
    .set({ revoked_at: sql<Date>`now()` })
    .where('tenant_id', '=', tenantId)
    .where('kind', '=', 'support')
    .where('revoked_at', 'is', null)
    .execute()

// The settings card's list: the last 10 support sessions (§20.5).
export const recentSessions = (trx: Tx, tenantId: string) =>
  trx
    .selectFrom('sessions')
    .select(['id', 'support_operator_name', 'created_at', 'expires_at', 'revoked_at'])
    .where('tenant_id', '=', tenantId)
    .where('kind', '=', 'support')
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .limit(10)
    .execute()

// The shop's one support user (§20.3), created on first use. No email, no
// password, no PIN; the unique index users_one_support keeps it to one.
export const ensureSupportUser = async (trx: Tx, tenantId: string): Promise<string> => {
  await trx
    .insertInto('users')
    .values({ tenant_id: tenantId, name: 'Zuru Support', role: 'support', email: null, pin_hash: null })
    .onConflict((oc) =>
      // A literal, so Postgres can match the partial index's predicate.
      oc.column('tenant_id').where('role', '=', sql.lit('support')).doNothing(),
    )
    .execute()
  const row = await trx
    .selectFrom('users')
    .select('id')
    .where('tenant_id', '=', tenantId)
    .where('role', '=', 'support')
    .executeTakeFirstOrThrow()
  return row.id
}

// A support session's end: 2 hours from now, never past the grant (§20.3).
export const supportSessionEnd = async (trx: Tx, grantExpiresAt: Date, hours: number) =>
  (
    await sql<{
      at: Date
    }>`select least(now() + make_interval(hours => ${hours}), ${grantExpiresAt}::timestamptz) as at`.execute(
      trx,
    )
  ).rows[0]?.at ?? grantExpiresAt

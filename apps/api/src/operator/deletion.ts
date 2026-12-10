// Deleting a shop's data (SPEC §19.8, D-094): only once delete_after has passed,
// as the migration role (zuru_owner), never from the console's role. Deletes
// the shop's media objects and receipt photos, then every row with its
// tenant_id in every table, children first (worked out from the foreign keys,
// so a new table is covered without editing this), inside the shop's tenant
// context (FORCE RLS applies to the owner too). operator_log keeps the record.
import { sql, type Kysely } from 'kysely'
import { loadSubscription } from '../billing/subscription.js'
import type { DB } from '../db/types.js'
import type { MediaPurpose } from '../media/variants.js'
import { variantKeys } from '../media/variants.js'
import { privateKey, type PrivateStore } from '../media/private-store.js'
import type { MediaStore } from '../media/store.js'

export type DeletionResult = { tenantId: string; name: string; tables: Record<string, number> }

// Tables with a tenant_id column (plus tenants itself), children before parents.
export const deletionOrder = async (db: Kysely<DB>): Promise<string[]> => {
  const { rows: tables } = await sql<{ name: string }>`
    select c.relname as name from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
      and (c.relname = 'tenants' or exists (
        select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped))
      and c.relname <> 'operator_log'
    order by 1`.execute(db)
  const { rows: fks } = await sql<{ child: string; parent: string }>`
    select c.conrelid::regclass::text as child, c.confrelid::regclass::text as parent
    from pg_constraint c where c.contype = 'f' and c.connamespace = 'public'::regnamespace`.execute(db)
  const names = new Set(tables.map((t) => t.name))
  const parents = new Map([...names].map((n) => [n, new Set<string>()]))
  for (const fk of fks)
    if (names.has(fk.child) && names.has(fk.parent) && fk.child !== fk.parent)
      parents.get(fk.child)?.add(fk.parent)
  // Kahn: repeatedly take tables no remaining table points at.
  const order: string[] = []
  const left = new Set(names)
  while (left.size > 0) {
    const leaf = [...left].sort().find((t) => ![...left].some((o) => parents.get(o)?.has(t)))
    if (!leaf) throw new Error(`deletionOrder: foreign key cycle among ${[...left].join(', ')}`)
    order.push(leaf)
    left.delete(leaf)
  }
  return order
}

export const deleteTenant = async (
  owner: Kysely<DB>,
  tenantId: string,
  opts: { media: MediaStore; privateMedia: PrivateStore; operatorId: string; force?: boolean },
): Promise<DeletionResult> => {
  const order = await deletionOrder(owner)
  const done = await owner.transaction().execute(async (trx) => {
    await sql`select set_config('app.tenant_id', ${tenantId}, true)`.execute(trx)
    const tenant = await trx
      .selectFrom('tenants')
      .select('name')
      .where('id', '=', tenantId)
      .executeTakeFirst()
    if (!tenant) throw new Error('deleteTenant: no such shop')
    const s = await loadSubscription(trx, tenantId)
    const due = s.status === 'ended' && s.delete_after !== null && s.today > s.delete_after
    if (!due && !opts.force) {
      throw new Error(
        `deleteTenant: ${tenant.name} is ${s.status}, deletable after ${s.delete_after ?? 'never'}`,
      )
    }
    const media = await trx
      .selectFrom('media')
      .select(['storage_key', 'purpose'])
      .where('tenant_id', '=', tenantId)
      .execute()
    const proofs = await trx
      .selectFrom('payment_claims')
      .select('proof_media_key')
      .where('tenant_id', '=', tenantId)
      .where('proof_media_key', 'is not', null)
      .execute()
    // An invite it was signed up with points at it; the invite is spent anyway.
    await trx.deleteFrom('signup_invites').where('used_by_tenant_id', '=', tenantId).execute()
    const tables: Record<string, number> = {}
    for (const table of order) {
      const col = table === 'tenants' ? 'id' : 'tenant_id'
      const res = await sql`delete from ${sql.table(table)} where ${sql.ref(col)} = ${tenantId}`.execute(trx)
      tables[table] = Number(res.numAffectedRows ?? 0n)
    }
    await trx
      .insertInto('operator_log')
      .values({
        operator_id: opts.operatorId,
        action: 'shop_deleted',
        tenant_id: tenantId,
        tenant_name: tenant.name,
        data: { tables, forced: Boolean(opts.force && !due) },
      })
      .execute()
    return { result: { tenantId, name: tenant.name, tables }, media, proofs }
  })
  // Objects after the rows are committed: a failure here leaves files, never rows.
  for (const m of done.media) {
    for (const key of variantKeys(m.storage_key, m.purpose as MediaPurpose)) await opts.media.delete(key)
  }
  for (const p of done.proofs)
    if (p.proof_media_key) await opts.privateMedia.delete(privateKey(p.proof_media_key))
  return done.result
}

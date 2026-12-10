// Transfer receipt photos are deleted 90 days after their claim is decided
// (SPEC §19.7, the privacy page). The object goes first, then the key, so a
// failure leaves the key for the next pass.
import type { Kysely } from 'kysely'
import type { DB } from '../../db/types.js'
import { privateKey, type PrivateStore } from '../../media/private-store.js'

export const PROOF_KEEP_DAYS = 90

export const deleteOldProofs = async (
  db: Kysely<DB>,
  store: PrivateStore,
  now = new Date(),
): Promise<number> => {
  const cutoff = new Date(now.getTime() - PROOF_KEEP_DAYS * 86_400_000)
  const rows = await db
    .selectFrom('payment_claims')
    .select(['id', 'proof_media_key'])
    .where('decided_at', '<', cutoff)
    .where('proof_media_key', 'is not', null)
    .limit(200)
    .execute()
  for (const r of rows) {
    if (!r.proof_media_key) continue
    await store.delete(privateKey(r.proof_media_key))
    await db.updateTable('payment_claims').set({ proof_media_key: null }).where('id', '=', r.id).execute()
  }
  return rows.length
}

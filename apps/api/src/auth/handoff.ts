// Spending a support handoff (SPEC §20.4): the operator API wrote the row (a
// system table, no tenant RLS); the dashboard posts the token once. One UPDATE
// marks it used only if it is unused and unexpired, so a token works once even
// with two requests at the same time. zuru_app holds SELECT and UPDATE (used_at)
// on this table and nothing else; no definer function is involved.
import { sql } from 'kysely'
import type { Database } from '../db/kysely.js'
import { hashToken, looksLikeToken } from './tokens.js'

export type SpentHandoff = { tenant_id: string; operator_id: string; operator_name: string }

export const spendHandoff = async (db: Database, rawToken: unknown): Promise<SpentHandoff | null> => {
  if (!looksLikeToken(rawToken)) return null
  const row = await db
    .updateTable('support_handoffs')
    .set({ used_at: sql<Date>`now()` })
    .where('token_hash', '=', hashToken(rawToken))
    .where('used_at', 'is', null)
    .where('expires_at', '>', sql<Date>`now()`)
    .returning(['tenant_id', 'operator_id', 'operator_name'])
    .executeTakeFirst()
  return row ?? null
}

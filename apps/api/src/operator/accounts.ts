// Operator account changes run as the owner role from the server (SPEC §19.8):
// the console's role can't change operators' names.
import type { Kysely } from 'kysely'
import type { DB } from '../db/types.js'

export const OPERATOR_NAME_MAX = 80

export type RenameResult = 'renamed' | 'unknown_email' | 'invalid_name'

// Sets the name shop owners see on Zuru support's changes (SPEC §20.3, D-106).
// Touches nothing else: password, authenticator key and sessions stay as they
// are. Sessions and handoffs already opened keep the name they were opened with.
export const renameOperator = async (
  db: Kysely<DB>,
  email: string,
  rawName: string,
): Promise<RenameResult> => {
  const name = rawName.trim()
  if (name.length === 0 || name.length > OPERATOR_NAME_MAX) return 'invalid_name'
  const res = await db
    .updateTable('operators')
    .set({ name, updated_at: new Date() })
    .where('email', '=', email.trim().toLowerCase())
    .executeTakeFirst()
  return res.numUpdatedRows > 0n ? 'renamed' : 'unknown_email'
}

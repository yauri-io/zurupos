// Operator sign-in: email + password + TOTP code (SPEC §19.8). One generic
// error for every failure, the password always checked (burnVerify) so timing
// says nothing, and a code accepted once (totp_last_step).
import type { Kysely } from 'kysely'
import { burnVerify, verifySecret } from '../../../auth/secrets.js'
import type { DB } from '../../../db/types.js'
import { apiError } from '../../../http/errors.js'
import { open } from '../../secret-box.js'
import { createSession } from '../../session.js'
import { matchStep } from '../../totp.js'

export const login = async (
  db: Kysely<DB>,
  totpKey: Buffer,
  input: { email: string; password: string; code: string },
  nowMs = Date.now(),
): Promise<string> => {
  const op = await db
    .selectFrom('operators')
    .select(['id', 'password_hash', 'totp_secret_enc', 'totp_last_step', 'is_active'])
    .where('email', '=', input.email.trim().toLowerCase())
    .executeTakeFirst()
  if (!op) {
    await burnVerify(input.password)
    throw apiError('UNAUTHENTICATED')
  }
  const passwordOk = await verifySecret(op.password_hash, input.password)
  const step = matchStep(open(totpKey, op.totp_secret_enc), input.code, nowMs)
  if (!passwordOk || !op.is_active || step === null) throw apiError('UNAUTHENTICATED')
  // Claim the step atomically, so the same code can't sign in twice.
  const claimed = await db
    .updateTable('operators')
    .set({ totp_last_step: BigInt(step), last_login_at: new Date() })
    .where('id', '=', op.id)
    .where((eb) => eb.or([eb('totp_last_step', 'is', null), eb('totp_last_step', '<', BigInt(step))]))
    .executeTakeFirst()
  if (claimed.numUpdatedRows === 0n) throw apiError('UNAUTHENTICATED')
  return createSession(db, op.id)
}

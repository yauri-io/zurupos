// Operator sessions (SPEC §19.4, §19.8): hashed tokens like dashboard sessions,
// 12-hour absolute expiry, their own cookie name and host. A tenant session or
// device token means nothing here, and an operator cookie means nothing to the
// tenant API (it only looks in `sessions`).
import type { FastifyReply } from 'fastify'
import type { Kysely } from 'kysely'
import { generateToken, hashToken, looksLikeToken } from '../auth/tokens.js'
import type { DB } from '../db/types.js'

export const OPERATOR_COOKIE = 'zuru_op_session'
export const OPERATOR_SESSION_TTL_MS = 12 * 3_600_000

export const createSession = async (db: Kysely<DB>, operatorId: string) => {
  const { token, hash } = generateToken()
  await db
    .insertInto('operator_sessions')
    .values({
      operator_id: operatorId,
      token_hash: hash,
      expires_at: new Date(Date.now() + OPERATOR_SESSION_TTL_MS),
    })
    .execute()
  return token
}

export const findSession = async (db: Kysely<DB>, token: unknown) => {
  if (!looksLikeToken(token)) return null
  const row = await db
    .selectFrom('operator_sessions as s')
    .innerJoin('operators as o', 'o.id', 's.operator_id')
    .select([
      's.id as session_id',
      's.expires_at',
      's.revoked_at',
      'o.id as operator_id',
      'o.email',
      'o.is_active',
    ])
    .where('s.token_hash', '=', hashToken(token))
    .executeTakeFirst()
  if (!row || row.revoked_at !== null || row.expires_at.getTime() <= Date.now() || !row.is_active) return null
  return { sessionId: row.session_id, operatorId: row.operator_id, email: row.email }
}

export const revokeSession = (db: Kysely<DB>, sessionId: string) =>
  db.updateTable('operator_sessions').set({ revoked_at: new Date() }).where('id', '=', sessionId).execute()

export const setOperatorCookie = (reply: FastifyReply, secure: boolean, token: string) =>
  reply.setCookie(OPERATOR_COOKIE, token, {
    httpOnly: true,
    secure,
    sameSite: 'strict',
    path: '/',
    maxAge: Math.floor(OPERATOR_SESSION_TTL_MS / 1000),
  })

export const clearOperatorCookie = (reply: FastifyReply, secure: boolean) =>
  reply.clearCookie(OPERATOR_COOKIE, { httpOnly: true, secure, sameSite: 'strict', path: '/' })

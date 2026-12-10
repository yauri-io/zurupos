// Undangan (SPEC §19.6, §19.8): single-use signup links. Only the token's
// SHA-256 is stored; the link is shown once, when it is created.
import type { Kysely } from 'kysely'
import { Type } from 'typebox'
import { generateToken } from '../../../auth/tokens.js'
import type { DB } from '../../../db/types.js'
import { apiError } from '../../../http/errors.js'
import { iso, isoOrNull } from '../../../http/serialize.js'
import type { App } from '../../../http/types.js'
import type { OperatorConfig } from '../../config.js'
import { requireOperator } from '../../context.js'

const tags = ['operator']
export const INVITE_TTL_MS = 7 * 86_400_000
const CreateBody = Type.Object(
  {
    trial_days: Type.Optional(Type.Integer({ minimum: 1, maximum: 30 })),
    note: Type.Optional(Type.String({ maxLength: 300 })),
  },
  { additionalProperties: false },
)
const Params = Type.Object({ id: Type.String({ format: 'uuid' }) }, { additionalProperties: false })

export const inviteRoutes = async (app: App, { db, config }: { db: Kysely<DB>; config: OperatorConfig }) => {
  app.get('/invites', { schema: { tags } }, async () => {
    const rows = await db
      .selectFrom('signup_invites as i')
      .leftJoin('tenants as t', 't.id', 'i.used_by_tenant_id')
      .select([
        'i.id',
        'i.trial_days',
        'i.expires_at',
        'i.used_at',
        'i.revoked_at',
        'i.created_at',
        't.name as used_by',
      ])
      .orderBy('i.created_at', 'desc')
      .limit(200)
      .execute()
    return {
      invites: rows.map((r) => ({
        id: r.id,
        trial_days: r.trial_days,
        expires_at: iso(r.expires_at),
        used_at: isoOrNull(r.used_at),
        revoked_at: isoOrNull(r.revoked_at),
        created_at: iso(r.created_at),
        used_by: r.used_by,
      })),
    }
  })

  app.post('/invites', { schema: { tags, body: CreateBody } }, async (request, reply) => {
    const operatorId = requireOperator(request).operatorId
    const { token, hash } = generateToken()
    const trialDays = request.body.trial_days ?? 14
    const invite = await db.transaction().execute(async (trx) => {
      const row = await trx
        .insertInto('signup_invites')
        .values({
          token_hash: hash,
          trial_days: trialDays,
          expires_at: new Date(Date.now() + INVITE_TTL_MS),
          created_by_operator_id: operatorId,
        })
        .returning(['id', 'expires_at'])
        .executeTakeFirstOrThrow()
      // Free-text notes about an invite go here, not on the invite (§19.4).
      await trx
        .insertInto('operator_log')
        .values({
          operator_id: operatorId,
          action: 'invite_created',
          data: { invite_id: row.id, trial_days: trialDays, note: request.body.note?.trim() || null },
        })
        .execute()
      return row
    })
    return reply.status(201).send({
      id: invite.id,
      trial_days: trialDays,
      expires_at: iso(invite.expires_at),
      link: `${config.dashboardUrl}/signup?undangan=${token}`,
    })
  })

  app.post('/invites/:id/revoke', { schema: { tags, params: Params } }, async (request) => {
    const operatorId = requireOperator(request).operatorId
    const res = await db
      .updateTable('signup_invites')
      .set({ revoked_at: new Date() })
      .where('id', '=', request.params.id)
      .where('used_at', 'is', null)
      .where('revoked_at', 'is', null)
      .executeTakeFirst()
    if (res.numUpdatedRows === 0n) throw apiError('CONFLICT', { reason: 'invite_closed' })
    await db
      .insertInto('operator_log')
      .values({ operator_id: operatorId, action: 'invite_revoked', data: { invite_id: request.params.id } })
      .execute()
    return { ok: true }
  })
}

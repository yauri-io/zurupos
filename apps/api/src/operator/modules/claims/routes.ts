// Klaim (SPEC §19.8): the queue, the receipt photo streamed from the private
// store, and *Tolak* with a public reason. *Terima* is record-payment with the
// claim's id (shops/actions.ts).
import type { Kysely } from 'kysely'
import { Type } from 'typebox'
import type { DB } from '../../../db/types.js'
import { apiError } from '../../../http/errors.js'
import { iso, money } from '../../../http/serialize.js'
import type { App } from '../../../http/types.js'
import { privateKey, PRIVATE_CONTENT_TYPE, type PrivateStore } from '../../../media/private-store.js'
import { enqueueEmail } from '../../../outbox/enqueue.js'
import { renderBillingNotice } from '../../../outbox/templates/billing-notice.js'
import type { OperatorConfig } from '../../config.js'
import { requireOperator } from '../../context.js'
import { shopRows } from '../shops/queries.js'

const tags = ['operator']
const Params = Type.Object({ id: Type.String({ format: 'uuid' }) }, { additionalProperties: false })
const RejectBody = Type.Object(
  {
    reason_public: Type.String({ minLength: 1, maxLength: 300 }),
    note_internal: Type.Optional(Type.String({ maxLength: 2000 })),
  },
  { additionalProperties: false },
)

export const claimRoutes = async (
  app: App,
  { db, config, privateMedia }: { db: Kysely<DB>; config: OperatorConfig; privateMedia: PrivateStore },
) => {
  // Oldest first, with what the operator needs to find it in the bank app.
  app.get('/claims', { schema: { tags } }, async () => {
    const rows = await db
      .selectFrom('payment_claims as c')
      .innerJoin('subscriptions as s', 's.tenant_id', 'c.tenant_id')
      .innerJoin('tenants as t', 't.id', 'c.tenant_id')
      .select([
        'c.id',
        'c.tenant_id',
        't.name as shop_name',
        's.reference_code',
        'c.months',
        'c.amount',
        'c.transferred_on',
        'c.sender_name',
        'c.sender_bank',
        'c.proof_media_key',
        'c.created_at',
      ])
      .where('c.status', '=', 'pending')
      .orderBy('c.created_at')
      .execute()
    return {
      claims: rows.map(({ proof_media_key, amount, created_at, ...r }) => ({
        ...r,
        amount: money(amount),
        has_proof: proof_media_key !== null,
        created_at: iso(created_at),
      })),
    }
  })

  app.get('/claims/:id/proof', { schema: { tags, params: Params } }, async (request, reply) => {
    const claim = await db
      .selectFrom('payment_claims')
      .select('proof_media_key')
      .where('id', '=', request.params.id)
      .executeTakeFirst()
    if (!claim?.proof_media_key) throw apiError('NOT_FOUND')
    const body = await privateMedia.get(privateKey(claim.proof_media_key))
    if (!body) throw apiError('NOT_FOUND')
    return reply
      .header('content-type', PRIVATE_CONTENT_TYPE)
      .header('cache-control', 'private, no-store')
      .header('content-disposition', 'inline')
      .send(body)
  })

  app.post('/claims/:id/reject', { schema: { tags, params: Params, body: RejectBody } }, async (request) => {
    const operatorId = requireOperator(request).operatorId
    const reason = request.body.reason_public.trim()
    await db.transaction().execute(async (trx) => {
      const claim = await trx
        .selectFrom('payment_claims')
        .select(['id', 'tenant_id', 'status'])
        .where('id', '=', request.params.id)
        .forUpdate()
        .executeTakeFirst()
      if (!claim) throw apiError('NOT_FOUND')
      if (claim.status !== 'pending') throw apiError('CONFLICT', { reason: 'claim_decided' })
      // Lock the shop's facts too, like every action (§19.8).
      const [shop] = await shopRows(trx, { id: claim.tenant_id, lock: true })
      if (!shop) throw apiError('NOT_FOUND')
      await trx
        .updateTable('payment_claims')
        .set({
          status: 'rejected',
          reject_reason_public: reason,
          decided_at: new Date(),
          decided_by_operator_id: operatorId,
        })
        .where('id', '=', claim.id)
        .execute()
      const facts = {
        trial_ends_at: shop.trial_ends_at,
        paid_until: shop.paid_until,
        paused_manually_at: shop.paused_manually_at?.toISOString() ?? null,
        pause_reason_public: shop.pause_reason_public,
        ended_at: shop.ended_at?.toISOString() ?? null,
        free_since: shop.free_since?.toISOString() ?? null,
        free_until: shop.free_until,
      }
      await trx
        .insertInto('billing_events')
        .values({
          tenant_id: claim.tenant_id,
          kind: 'claim_rejected',
          claim_id: claim.id,
          reason_public: reason,
          note_internal: request.body.note_internal?.trim() || null,
          before: facts,
          after: facts,
          actor_operator_id: operatorId,
        })
        .execute()
      if (shop.owner_email) {
        await enqueueEmail(trx, {
          tenantId: claim.tenant_id,
          kind: 'billing_notice',
          to: [shop.owner_email],
          email: renderBillingNotice({
            locale: shop.owner_locale === 'en' ? 'en' : 'id',
            shopName: shop.name,
            link: `${config.dashboardUrl}/billing`,
            notice: { kind: 'claim_rejected', reason },
          }),
        })
      }
    })
    return { ok: true }
  })
}

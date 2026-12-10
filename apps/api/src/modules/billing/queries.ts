// Billing reads and the claim insert (SPEC §19.4, §19.7). zuru_app reads every
// billing_events column except note_internal, so it is never selected here.
import type { Tx } from '../../db/with-tenant.js'

export const findPendingClaim = (trx: Tx, tenantId: string) =>
  trx
    .selectFrom('payment_claims')
    .select('id')
    .where('tenant_id', '=', tenantId)
    .where('status', '=', 'pending')
    .executeTakeFirst()

export const listClaims = (trx: Tx, tenantId: string, limit: number) =>
  trx
    .selectFrom('payment_claims')
    .select([
      'id',
      'months',
      'amount',
      'transferred_on',
      'sender_name',
      'sender_bank',
      'proof_media_key',
      'status',
      'reject_reason_public',
      'created_at',
      'decided_at',
    ])
    .where('tenant_id', '=', tenantId)
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .limit(limit)
    .execute()

export const listEvents = (trx: Tx, tenantId: string, limit: number) =>
  trx
    .selectFrom('billing_events')
    .select([
      'id',
      'kind',
      'days',
      'months',
      'amount',
      'paid_on',
      'receipt_number',
      'reason_public',
      'after',
      'created_at',
    ])
    .where('tenant_id', '=', tenantId)
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .limit(limit)
    .execute()

// Only the columns zuru_app may insert (§19.4): a claim is born pending.
export const insertClaim = (
  trx: Tx,
  row: {
    tenant_id: string
    months: number
    amount: bigint
    transferred_on: string
    sender_name: string
    sender_bank: string
    proof_media_key: string | null
    created_by_user_id: string
  },
) => trx.insertInto('payment_claims').values(row).returning('id').executeTakeFirstOrThrow()

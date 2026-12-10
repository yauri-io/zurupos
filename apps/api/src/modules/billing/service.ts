// The owner's Langganan page and *Saya sudah transfer* claims (SPEC §19.7).
// The amount always comes from the price, never from the client.
import type { AuthContext } from '../../auth/context.js'
import { loadSubscription, type LoadedSubscription } from '../../billing/subscription.js'
import type { BillingConfig } from '../../config/env.js'
import type { Tx } from '../../db/with-tenant.js'
import { claimAmount, MONTHLY_PRICE } from '../../domain/billing-price.js'
import { addDays } from '../../domain/subscription-status.js'
import { apiError } from '../../http/errors.js'
import { iso, isoOrNull, money } from '../../http/serialize.js'
import { subscriptionSummary } from './present.js'
import * as q from './queries.js'
import type { ClaimForm } from './read-claim.js'

// A transfer older than this is a matter for the operator, not the form.
export const CLAIM_MAX_AGE_DAYS = 60
const HISTORY_CLAIMS = 20
const HISTORY_EVENTS = 50

export type BillingDeps = { billing: BillingConfig }

// Open-ended free (D-102) has nothing to pay for; an ended shop always may pay.
const claimsAllowed = (s: LoadedSubscription) => s.coverage_end !== null || s.status === 'ended'

const yearlyPrice = (s: LoadedSubscription, deps: BillingDeps) =>
  claimAmount(12, { offered: s.yearly_offered, price: deps.billing.yearlyPrice })

type ClaimRow = Awaited<ReturnType<typeof q.listClaims>>[number]
const presentClaim = (c: ClaimRow) => ({
  id: c.id,
  months: c.months,
  amount: money(c.amount),
  transferred_on: c.transferred_on,
  sender_name: c.sender_name,
  sender_bank: c.sender_bank,
  has_proof: c.proof_media_key !== null,
  status: c.status as 'pending' | 'accepted' | 'rejected',
  reject_reason_public: c.reject_reason_public,
  created_at: iso(c.created_at),
  decided_at: isoOrNull(c.decided_at),
})

type EventKind =
  | 'trial_started'
  | 'days_added'
  | 'payment_recorded'
  | 'paused'
  | 'resumed'
  | 'dates_corrected'
  | 'ended'
  | 'reactivated'
  | 'claim_rejected'
  | 'free_started'
  | 'free_ended'

const factDate = (after: unknown, key: string): string | null => {
  const value = after !== null && typeof after === 'object' ? (after as Record<string, unknown>)[key] : null
  return typeof value === 'string' && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) ? value : null
}

export const billingPage = async (trx: Tx, auth: AuthContext, deps: BillingDeps) => {
  const [s, claims, events] = await Promise.all([
    loadSubscription(trx, auth.tenantId),
    q.listClaims(trx, auth.tenantId, HISTORY_CLAIMS),
    q.listEvents(trx, auth.tenantId, HISTORY_EVENTS),
  ])
  const pending = claims.find((c) => c.status === 'pending') ?? null
  const yearly = yearlyPrice(s, deps)
  const t = deps.billing
  return {
    subscription: subscriptionSummary(s),
    reference_code: s.reference_code,
    price: { monthly: money(MONTHLY_PRICE), yearly: yearly === null ? null : money(yearly) },
    transfer: {
      bank_name: t.bankName,
      account_number: t.accountNumber,
      account_holder: t.accountHolder,
      qris_image_url: t.qrisImageUrl,
    },
    can_claim: pending === null && claimsAllowed(s),
    pending_claim: pending === null ? null : presentClaim(pending),
    claims: claims.map(presentClaim),
    events: events.map((e) => ({
      id: e.id,
      kind: e.kind as EventKind,
      days: e.days,
      months: e.months,
      amount: e.amount === null ? null : money(e.amount),
      paid_on: e.paid_on,
      receipt_number: e.receipt_number,
      reason_public: e.reason_public,
      trial_ends_at: factDate(e.after, 'trial_ends_at'),
      paid_until: factDate(e.after, 'paid_until'),
      free_until: factDate(e.after, 'free_until'),
      created_at: iso(e.created_at),
    })),
  }
}

// Validates against the shop's facts and inserts a pending claim. The partial
// unique index also stops a second pending claim from a parallel request.
export const createClaim = async (
  trx: Tx,
  auth: AuthContext,
  deps: BillingDeps,
  form: Omit<ClaimForm, 'proof'>,
  proofKey: string | null,
) => {
  const s = await loadSubscription(trx, auth.tenantId)
  if (!claimsAllowed(s)) throw apiError('CONFLICT', { reason: 'free' })
  const amount = claimAmount(form.months, { offered: s.yearly_offered, price: deps.billing.yearlyPrice })
  if (amount === null) throw apiError('VALIDATION', { field: 'months', problem: 'yearly_not_offered' })
  if (form.transferredOn > s.today)
    throw apiError('VALIDATION', { field: 'transferred_on', problem: 'future' })
  if (form.transferredOn < addDays(s.today, -CLAIM_MAX_AGE_DAYS)) {
    throw apiError('VALIDATION', { field: 'transferred_on', problem: 'too_old' })
  }
  if (await q.findPendingClaim(trx, auth.tenantId)) throw apiError('CONFLICT', { reason: 'claim_pending' })
  await q.insertClaim(trx, {
    tenant_id: auth.tenantId,
    months: form.months,
    amount,
    transferred_on: form.transferredOn,
    sender_name: form.senderName,
    sender_bank: form.senderBank,
    proof_media_key: proofKey,
    created_by_user_id: auth.userId,
  })
  return billingPage(trx, auth, deps)
}

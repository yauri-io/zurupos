// Billing payloads (SPEC §19.3, §19.7). Amounts are whole rupiah.
import { Type } from 'typebox'
import { Nullable } from '../../http/schemas.js'

export const DateOnly = Type.String({ format: 'date' })

export const SubscriptionStatus = Type.Union([
  Type.Literal('trial'),
  Type.Literal('active'),
  Type.Literal('free'),
  Type.Literal('past_due'),
  Type.Literal('paused'),
  Type.Literal('ended'),
])

// For the cashier app (bootstrap, staff picker): no dates beyond coverage.
export const SubscriptionBrief = Type.Object({
  status: SubscriptionStatus,
  coverage_end: Nullable(DateOnly),
})

// For the dashboard's banners and route guard (/auth/me), owner and manager
// alike: dates and day counts, never amounts. Day counts are from today's
// business date and null when the date is null (open-ended free).
export const SubscriptionSummary = Type.Object({
  status: SubscriptionStatus,
  today: DateOnly,
  coverage_end: Nullable(DateOnly),
  free_until: Nullable(DateOnly),
  pause_from: Nullable(DateOnly),
  ends_from: Nullable(DateOnly),
  delete_after: Nullable(DateOnly),
  days_left: Nullable(Type.Integer()),
  days_until_pause: Nullable(Type.Integer()),
  days_until_end: Nullable(Type.Integer()),
})

const Money = Type.Integer({ minimum: 0 })
const DateTime = Type.String({ format: 'date-time' })

export const ClaimStatus = Type.Union([
  Type.Literal('pending'),
  Type.Literal('accepted'),
  Type.Literal('rejected'),
])

export const Claim = Type.Object({
  id: Type.String({ format: 'uuid' }),
  months: Type.Integer(),
  amount: Money,
  transferred_on: DateOnly,
  sender_name: Type.String(),
  sender_bank: Type.String(),
  // The photo itself is private: only the operator console streams it (B3).
  has_proof: Type.Boolean(),
  status: ClaimStatus,
  reject_reason_public: Nullable(Type.String()),
  created_at: DateTime,
  decided_at: Nullable(DateTime),
})

export const BillingEventKind = Type.Union([
  Type.Literal('trial_started'),
  Type.Literal('days_added'),
  Type.Literal('payment_recorded'),
  Type.Literal('paused'),
  Type.Literal('resumed'),
  Type.Literal('dates_corrected'),
  Type.Literal('ended'),
  Type.Literal('reactivated'),
  Type.Literal('claim_rejected'),
  Type.Literal('free_started'),
  Type.Literal('free_ended'),
])

// What the owner may see of a billing event: never note_internal or the operator.
export const BillingEvent = Type.Object({
  id: Type.String({ format: 'uuid' }),
  kind: BillingEventKind,
  days: Nullable(Type.Integer()),
  months: Nullable(Type.Integer()),
  amount: Nullable(Money),
  paid_on: Nullable(DateOnly),
  receipt_number: Nullable(Type.String()),
  reason_public: Nullable(Type.String()),
  // The facts after the change, for "extended to …" lines.
  trial_ends_at: Nullable(DateOnly),
  paid_until: Nullable(DateOnly),
  free_until: Nullable(DateOnly),
  created_at: DateTime,
})

// GET /v1/billing, the owner's Langganan page (SPEC §19.7).
export const BillingPage = Type.Object({
  subscription: SubscriptionSummary,
  reference_code: Type.String(),
  price: Type.Object({ monthly: Money, yearly: Nullable(Money) }),
  // From env; null fields mean the page asks the owner to contact us instead.
  transfer: Type.Object({
    bank_name: Nullable(Type.String()),
    account_number: Nullable(Type.String()),
    account_holder: Nullable(Type.String()),
    qris_image_url: Nullable(Type.String()),
  }),
  // False with a pending claim, or while the shop is free with no end date.
  can_claim: Type.Boolean(),
  pending_claim: Nullable(Claim),
  claims: Type.Array(Claim),
  events: Type.Array(BillingEvent),
})

export const CLAIM_CONSUMES = ['multipart/form-data']

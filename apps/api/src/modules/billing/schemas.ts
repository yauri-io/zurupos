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

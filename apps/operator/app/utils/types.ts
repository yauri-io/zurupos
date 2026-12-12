// Shapes of the operator API's answers (apps/api/src/operator/modules).
import type { Status } from './status'

export type Shop = {
  id: string
  name: string
  status: Status
  today: string
  coverage_end: string | null
  pause_from: string | null
  ends_from: string | null
  delete_after: string | null
  trial_ends_at: string
  paid_until: string | null
  paused_manually_at: string | null
  pause_reason_public: string | null
  ended_at: string | null
  free: boolean
  free_until: string | null
  reference_code: string
  yearly_offered: boolean
  promoter_id: string | null
  // From the invite the shop signed up with (D-109).
  promoter_name: string | null
  owner_name: string | null
  owner_email: string | null
  phone: string | null
  whatsapp: string | null
  created_at: string
  last_order_at: string | null
  last_device_seen_at: string | null
  orders_7d: number
  gone_quiet: boolean
  due_for_deletion: boolean
  // When the owner's support access ends, if it's on (SPEC §20.5).
  support_until: string | null
}

export type BillingEvent = {
  id: string
  kind: string
  days: number | null
  months: number | null
  amount: number | null
  paid_on: string | null
  bank_reference: string | null
  receipt_number: string | null
  reason_public: string | null
  note_internal: string | null
  before: Record<string, unknown> | null
  after: Record<string, unknown> | null
  by_operator: boolean
  created_at: string
}

export type Claim = {
  id: string
  months: number
  amount: number
  transferred_on: string
  sender_name: string
  sender_bank: string
  has_proof: boolean
  status: 'pending' | 'accepted' | 'rejected'
  reject_reason_public: string | null
  created_at: string
  decided_at: string | null
}

export type QueuedClaim = Omit<Claim, 'status' | 'reject_reason_public' | 'decided_at'> & {
  tenant_id: string
  shop_name: string
  reference_code: string
}

export type SupportCard = {
  active_until: string | null
  requested_at: string | null
  grants: { expires_at: string; revoked_at: string | null }[]
}

export type ShopDetail = {
  shop: Shop
  menu_published: boolean
  daily: { date: string; orders_paid: number; orders_voided: number; staff_logins: number }[]
  events: BillingEvent[]
  claims: Claim[]
  support: SupportCard
}

type Brief = { id: string; name: string; status: Status; coverage_end: string | null }
export type Summary = {
  counts: Record<Status, number>
  paid_this_month: { shops: number; rupiah: number }
  claims_waiting: number
  trials_ending: Brief[]
  past_due: (Brief & { pause_from: string | null })[]
  pausing_tomorrow: Brief[]
  due_for_deletion: (Brief & { delete_after: string | null })[]
  gone_quiet: (Brief & { last_order_at: string | null; last_device_seen_at: string | null })[]
}

export type Invite = {
  id: string
  trial_days: number
  expires_at: string
  used_at: string | null
  revoked_at: string | null
  created_at: string
  used_by: string | null
  // A pre-filled invite (SPEC §20.7); all null for a plain one.
  shop_name: string | null
  owner_name: string | null
  owner_email: string | null
  owner_phone: string | null
  promoter_name: string | null
}

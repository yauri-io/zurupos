// A shop's derived state, from the one status function (SPEC §19.2), and the
// "gone quiet" rule of the Ringkasan (§19.8).
import { subscriptionState, type SubscriptionState } from '../../../domain/subscription-status.js'
import type { ShopRow } from './queries.js'

export const stateOf = (r: ShopRow): SubscriptionState =>
  subscriptionState(
    {
      trial_ends_at: r.trial_ends_at,
      paid_until: r.paid_until,
      paused_manually: r.paused_manually_at !== null,
      ended_on: r.ended_on,
      free: r.free_since !== null,
      free_until: r.free_since === null ? null : r.free_until,
    },
    r.today,
  )

const DAY_MS = 86_400_000

// Trial or active (or free), and either no paid orders on the last 2 business
// days after having had some before, or no device seen for 48 h (also never,
// once the shop is 2 days old).
export const goneQuiet = (r: ShopRow, s: SubscriptionState, now = Date.now()): boolean => {
  if (!['trial', 'active', 'free'].includes(s.status)) return false
  const stoppedSelling = r.orders_before > 0 && r.orders_last2 === 0
  const seen = r.last_device_seen_at ?? (now - r.created_at.getTime() > 2 * DAY_MS ? null : r.created_at)
  const noDevice = seen === null || now - seen.getTime() > 2 * DAY_MS
  return stoppedSelling || noDevice
}

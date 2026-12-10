// Subscription summaries for other modules' responses (SPEC §19.3).
import type { LoadedSubscription } from '../../billing/subscription.js'
import { daysBetween } from '../../domain/subscription-status.js'

const daysFrom = (today: string, day: string | null) => (day === null ? null : daysBetween(today, day))

export const subscriptionBrief = (s: LoadedSubscription) => ({
  status: s.status,
  coverage_end: s.coverage_end,
})

export const subscriptionSummary = (s: LoadedSubscription) => ({
  status: s.status,
  today: s.today,
  coverage_end: s.coverage_end,
  free_until: s.free_until,
  pause_from: s.pause_from,
  ends_from: s.ends_from,
  delete_after: s.delete_after,
  days_left: daysFrom(s.today, s.coverage_end),
  days_until_pause: daysFrom(s.today, s.pause_from),
  days_until_end: daysFrom(s.today, s.ends_from),
})

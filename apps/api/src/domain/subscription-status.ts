// A shop's subscription status, derived from its stored facts (SPEC §19.2,
// D-100, D-102). Pure: the caller passes the shop's current business date.
// Nothing else computes a status; the API, the operator console and the emails
// all call this.
//
// Dates are "YYYY-MM-DD" business dates and every one is an inclusive day:
//   coverage_end  last covered day: greatest(trial_ends_at, paid_until,
//                 free_until); null while the shop is free with no end date
//   pause_from    first day paused by date (coverage_end + 15)
//   ends_from     first day ended: by date (coverage_end + 61), or the
//                 business date the operator ended it, whichever is earlier
//   delete_after  last day the data is kept: ends_from + 30. The shop's data
//                 may be deleted once today > delete_after (D-094).
// The 14 and 60 days are the published terms (D-094). pause_from, ends_from
// and delete_after are projections while the shop is not there yet, and null
// when nothing will ever end it (open-ended free).

export type SubscriptionStatus = 'trial' | 'active' | 'free' | 'past_due' | 'paused' | 'ended'

export const SUBSCRIPTION_STATUSES: readonly SubscriptionStatus[] = [
  'trial',
  'active',
  'free',
  'past_due',
  'paused',
  'ended',
]

export type SubscriptionFacts = {
  trial_ends_at: string
  paid_until: string | null
  // paused_manually_at is not null
  paused_manually: boolean
  // The business date of ended_at, or null when the operator hasn't ended it.
  ended_on: string | null
  // free_since is not null (D-102). free_until null with free = open-ended.
  free: boolean
  free_until: string | null
}

export type SubscriptionState = {
  status: SubscriptionStatus
  coverage_end: string | null
  pause_from: string | null
  ends_from: string | null
  delete_after: string | null
}

export const PAUSE_AFTER_DAYS = 14
export const END_AFTER_DAYS = 60
export const DELETE_AFTER_DAYS = 30

const toUtc = (day: string) => new Date(`${day}T00:00:00Z`)
export const addDays = (day: string, n: number): string => {
  const d = toUtc(day)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
// Whole days from `from` to `to` (negative when `to` is earlier).
export const daysBetween = (from: string, to: string): number =>
  Math.round((toUtc(to).getTime() - toUtc(from).getTime()) / 86_400_000)

// "YYYY-MM-DD" strings compare in date order.
const latest = (days: readonly (string | null)[]) =>
  days.reduce<string | null>((a, b) => (b !== null && (a === null || b > a) ? b : a), null)
const earlier = (a: string, b: string) => (a < b ? a : b)

export const subscriptionState = (facts: SubscriptionFacts, today: string): SubscriptionState => {
  const openFree = facts.free && facts.free_until === null
  const coverageEnd = openFree
    ? null
    : latest([facts.trial_ends_at, facts.paid_until, facts.free ? facts.free_until : null])
  const pauseFrom = coverageEnd === null ? null : addDays(coverageEnd, PAUSE_AFTER_DAYS + 1)
  const endsByDate = coverageEnd === null ? null : addDays(coverageEnd, END_AFTER_DAYS + 1)
  const endsFrom =
    facts.ended_on === null
      ? endsByDate
      : endsByDate === null
        ? facts.ended_on
        : earlier(facts.ended_on, endsByDate)
  const freeToday = facts.free && (facts.free_until === null || facts.free_until >= today)

  // Precedence is top to bottom (SPEC §19.2). Free sits above active and trial:
  // a free shop isn't charged even with paid days left. An operator end or pause
  // still wins over free.
  const status: SubscriptionStatus =
    facts.ended_on !== null || (endsByDate !== null && today >= endsByDate)
      ? 'ended'
      : facts.paused_manually || (pauseFrom !== null && today >= pauseFrom)
        ? 'paused'
        : coverageEnd !== null && today > coverageEnd
          ? 'past_due'
          : freeToday
            ? 'free'
            : facts.paid_until !== null && facts.paid_until >= today
              ? 'active'
              : 'trial'

  return {
    status,
    coverage_end: coverageEnd,
    pause_from: pauseFrom,
    ends_from: endsFrom,
    delete_after: endsFrom === null ? null : addDays(endsFrom, DELETE_AFTER_DAYS),
  }
}

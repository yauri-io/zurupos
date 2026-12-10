// A shop's subscription status, derived from its stored facts (SPEC §19.2,
// D-100). Pure: the caller passes the shop's current business date. Nothing
// else computes a status; the API, the operator console and the emails all
// call this.
//
// Dates are "YYYY-MM-DD" business dates and every one is an inclusive day:
//   coverage_end  last covered day: greatest(trial_ends_at, paid_until)
//   pause_from    first day paused by date (coverage_end + 15)
//   ends_from     first day ended: by date (coverage_end + 61), or the
//                 business date the operator ended it, whichever is earlier
//   delete_after  last day the data is kept: ends_from + 30. The shop's data
//                 may be deleted once today > delete_after (D-094).
// The 14 and 60 days are the published terms (D-094). pause_from, ends_from
// and delete_after are projections while the shop is not there yet.

export type SubscriptionStatus = 'trial' | 'active' | 'past_due' | 'paused' | 'ended'

export type SubscriptionFacts = {
  trial_ends_at: string
  paid_until: string | null
  // paused_manually_at is not null
  paused_manually: boolean
  // The business date of ended_at, or null when the operator hasn't ended it.
  ended_on: string | null
}

export type SubscriptionState = {
  status: SubscriptionStatus
  coverage_end: string
  pause_from: string
  ends_from: string
  delete_after: string
}

export const PAUSE_AFTER_DAYS = 14
export const END_AFTER_DAYS = 60
export const DELETE_AFTER_DAYS = 30

const toUtc = (day: string) => new Date(`${day}T00:00:00Z`)
const addDays = (day: string, n: number): string => {
  const d = toUtc(day)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
// "YYYY-MM-DD" strings compare in date order.
const later = (a: string, b: string) => (a > b ? a : b)
const earlier = (a: string, b: string) => (a < b ? a : b)

export const subscriptionState = (facts: SubscriptionFacts, today: string): SubscriptionState => {
  const coverageEnd =
    facts.paid_until === null ? facts.trial_ends_at : later(facts.trial_ends_at, facts.paid_until)
  const pauseFrom = addDays(coverageEnd, PAUSE_AFTER_DAYS + 1)
  const endsByDate = addDays(coverageEnd, END_AFTER_DAYS + 1)
  const endsFrom = facts.ended_on === null ? endsByDate : earlier(facts.ended_on, endsByDate)

  // Precedence is top to bottom (SPEC §19.2).
  const status: SubscriptionStatus =
    facts.ended_on !== null || today >= endsByDate
      ? 'ended'
      : facts.paused_manually || today >= pauseFrom
        ? 'paused'
        : today > coverageEnd
          ? 'past_due'
          : facts.paid_until !== null && facts.paid_until >= today
            ? 'active'
            : 'trial'

  return {
    status,
    coverage_end: coverageEnd,
    pause_from: pauseFrom,
    ends_from: endsFrom,
    delete_after: addDays(endsFrom, DELETE_AFTER_DAYS),
  }
}

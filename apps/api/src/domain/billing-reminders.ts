// Which billing reminder is due today (SPEC §19.7, D-103). Pure: the scheduler
// passes the shop's derived state and business date. Each reminder has a short
// window instead of one exact day, so a missed scheduler day still sends it;
// windows don't overlap, so a pass finds at most one. The anchor is the
// coverage end: a payment or extra days move it, and the reminders start over.
// The billing_email_runs key (shop, kind, anchor) makes each one go out once.
//
// Never for open-ended free (nothing ends), and none for an operator's pause or
// end: those actions send their own email (B3).
import { addDays, daysBetween, type SubscriptionStatus } from './subscription-status.js'

export type ReminderKind =
  | 'trial_ending'
  | 'coverage_ending'
  | 'coverage_ends_today'
  | 'past_due_1'
  | 'past_due_7'
  | 'paused'
  | 'ended'

export type ReminderInput = {
  status: SubscriptionStatus
  today: string
  coverage_end: string | null
  pause_from: string | null
  ends_from: string | null
  // The operator paused or ended it by hand.
  paused_manually: boolean
  ended_by_operator: boolean
}

export type DueReminder = { kind: ReminderKind; anchor: string }

export const TRIAL_NOTICE_DAYS = 3
export const COVERAGE_NOTICE_DAYS = 7

export const dueReminder = (s: ReminderInput): DueReminder | null => {
  if (s.coverage_end === null) return null
  const anchor = s.coverage_end
  const left = daysBetween(s.today, s.coverage_end) // days of coverage after today
  const late = -left // days past the coverage end
  const at = (kind: ReminderKind): DueReminder => ({ kind, anchor })

  switch (s.status) {
    case 'trial':
      return left >= 1 && left <= TRIAL_NOTICE_DAYS ? at('trial_ending') : null
    case 'active':
    case 'free': // a dated free period (open-ended has no coverage end)
      if (left === 0) return at('coverage_ends_today')
      return left >= 1 && left <= COVERAGE_NOTICE_DAYS ? at('coverage_ending') : null
    case 'past_due':
      if (late >= 1 && late <= 6) return at('past_due_1')
      return late >= 7 ? at('past_due_7') : null
    case 'paused':
      if (s.paused_manually || s.pause_from === null) return null
      return s.today < addDays(s.pause_from, 7) ? at('paused') : null
    case 'ended':
      if (s.ended_by_operator || s.ends_from === null) return null
      return s.today < addDays(s.ends_from, 7) ? at('ended') : null
  }
}

// SPEC §19.7: which reminder is due on which day, from the derived state.
import { describe, expect, it } from 'vitest'
import { dueReminder } from '../../src/domain/billing-reminders.js'
import { subscriptionState, type SubscriptionFacts } from '../../src/domain/subscription-status.js'

const facts = (over: Partial<SubscriptionFacts> = {}): SubscriptionFacts => ({
  trial_ends_at: '2026-12-24',
  paid_until: null,
  paused_manually: false,
  ended_on: null,
  free: false,
  free_until: null,
  ...over,
})
const due = (f: SubscriptionFacts, today: string) =>
  dueReminder({
    ...subscriptionState(f, today),
    today,
    paused_manually: f.paused_manually,
    ended_by_operator: f.ended_on !== null,
  })

describe('trial (ends 2026-12-24)', () => {
  it.each([
    ['2026-12-20', null],
    ['2026-12-21', 'trial_ending'], // 3 days left
    ['2026-12-23', 'trial_ending'], // 1 day left
    ['2026-12-24', null], // the last day: no separate trial email
    ['2026-12-25', 'past_due_1'],
    ['2026-12-30', 'past_due_1'], // day 6
    ['2026-12-31', 'past_due_7'], // day 7
    ['2027-01-07', 'past_due_7'], // day 14
    ['2027-01-08', 'paused'], // pause_from
    ['2027-01-14', 'paused'], // pause_from + 6
    ['2027-01-15', null],
    ['2027-02-23', 'ended'], // ends_from
    ['2027-03-01', 'ended'], // ends_from + 6
    ['2027-03-02', null],
  ])('%s → %s', (today, kind) => {
    expect(due(facts(), today)?.kind ?? null).toBe(kind)
  })

  it('anchors on the coverage end', () => {
    expect(due(facts(), '2026-12-22')).toEqual({ kind: 'trial_ending', anchor: '2026-12-24' })
  })
})

describe('paid (until 2027-01-31)', () => {
  const paid = facts({ paid_until: '2027-01-31' })
  it.each([
    ['2027-01-23', null],
    ['2027-01-24', 'coverage_ending'], // 7 days left
    ['2027-01-30', 'coverage_ending'],
    ['2027-01-31', 'coverage_ends_today'],
    ['2027-02-01', 'past_due_1'],
  ])('%s → %s', (today, kind) => {
    expect(due(paid, today)?.kind ?? null).toBe(kind)
  })

  it('a payment moves the anchor, so the reminders start over', () => {
    const renewed = facts({ paid_until: '2027-02-28' })
    expect(due(paid, '2027-01-30')).toEqual({ kind: 'coverage_ending', anchor: '2027-01-31' })
    expect(due(renewed, '2027-02-27')).toEqual({ kind: 'coverage_ending', anchor: '2027-02-28' })
  })
})

describe('free and the operator (D-102)', () => {
  it('open-ended free: never', () => {
    for (const today of ['2026-12-21', '2027-01-08', '2028-01-01']) {
      expect(due(facts({ free: true }), today)).toBeNull()
    }
  })

  it('dated free: reminded before it ends, like a paid period', () => {
    const dated = facts({ free: true, free_until: '2027-03-31' })
    expect(due(dated, '2027-03-25')).toEqual({ kind: 'coverage_ending', anchor: '2027-03-31' })
    expect(due(dated, '2027-03-31')?.kind).toBe('coverage_ends_today')
  })

  it('no reminder for a pause or end by the operator (B3 sends its own)', () => {
    expect(due(facts({ paused_manually: true }), '2026-12-22')).toBeNull()
    expect(due(facts({ ended_on: '2026-12-22' }), '2026-12-22')).toBeNull()
  })
})

// SPEC §19.2: every status boundary, day by day.
import { describe, expect, it } from 'vitest'
import {
  subscriptionState,
  type SubscriptionFacts,
  type SubscriptionStatus,
} from '../../src/domain/subscription-status.js'

const facts = (over: Partial<SubscriptionFacts> = {}): SubscriptionFacts => ({
  trial_ends_at: '2026-12-24',
  paid_until: null,
  paused_manually: false,
  ended_on: null,
  ...over,
})
const status = (f: SubscriptionFacts, today: string) => subscriptionState(f, today).status

describe('trial only (trial ends 2026-12-24)', () => {
  // Coverage ends 12-24 → paused from 01-08 (+15), ended from 02-23 (+61).
  it.each<[string, SubscriptionStatus]>([
    ['2026-12-10', 'trial'], // signup day
    ['2026-12-24', 'trial'], // last trial day
    ['2026-12-25', 'past_due'], // first day after coverage
    ['2027-01-07', 'past_due'], // coverage_end + 14
    ['2027-01-08', 'paused'], // coverage_end + 15
    ['2027-02-22', 'paused'], // coverage_end + 60
    ['2027-02-23', 'ended'], // coverage_end + 61
    ['2027-06-01', 'ended'],
  ])('%s → %s', (today, expected) => {
    expect(status(facts(), today)).toBe(expected)
  })

  it('reports the projected dates', () => {
    expect(subscriptionState(facts(), '2026-12-10')).toEqual({
      status: 'trial',
      coverage_end: '2026-12-24',
      pause_from: '2027-01-08',
      ends_from: '2027-02-23',
      delete_after: '2027-03-25',
    })
  })
})

describe('paid (paid until 2027-01-31)', () => {
  const paid = facts({ trial_ends_at: '2026-12-24', paid_until: '2027-01-31' })
  it.each<[string, SubscriptionStatus]>([
    ['2026-12-24', 'active'], // paid during the trial: active, not trial
    ['2027-01-31', 'active'], // last paid day
    ['2027-02-01', 'past_due'],
    ['2027-02-14', 'past_due'], // + 14
    ['2027-02-15', 'paused'], // + 15
    ['2027-04-01', 'paused'], // + 60 (2027 is not a leap year)
    ['2027-04-02', 'ended'], // + 61
  ])('%s → %s', (today, expected) => {
    expect(status(paid, today)).toBe(expected)
  })

  it('coverage is the later of the trial end and the paid date', () => {
    // Paid until a date inside the trial (e.g. after a correction): the trial still covers.
    const early = facts({ trial_ends_at: '2026-12-24', paid_until: '2026-12-15' })
    expect(subscriptionState(early, '2026-12-20')).toMatchObject({
      status: 'trial',
      coverage_end: '2026-12-24',
    })
    expect(subscriptionState(early, '2026-12-25')).toMatchObject({ status: 'past_due' })
    expect(subscriptionState(paid, '2027-01-01').coverage_end).toBe('2027-01-31')
  })
})

describe('manual pause', () => {
  it('pauses a trial and an active shop at once', () => {
    expect(status(facts({ paused_manually: true }), '2026-12-10')).toBe('paused')
    expect(status(facts({ paid_until: '2027-01-31', paused_manually: true }), '2027-01-10')).toBe('paused')
  })

  it("doesn't stop the clock: a paused shop still ends 61 days after coverage", () => {
    const paused = facts({ paused_manually: true })
    expect(status(paused, '2027-02-22')).toBe('paused')
    expect(status(paused, '2027-02-23')).toBe('ended')
  })

  it('a past-due shop paused by hand is paused', () => {
    expect(status(facts({ paused_manually: true }), '2026-12-30')).toBe('paused')
  })
})

describe('ended', () => {
  it('by the operator: ended at once, even during the trial or while paid', () => {
    expect(status(facts({ ended_on: '2026-12-12' }), '2026-12-12')).toBe('ended')
    expect(status(facts({ paid_until: '2027-03-31', ended_on: '2027-01-05' }), '2027-01-05')).toBe('ended')
    expect(status(facts({ paused_manually: true, ended_on: '2026-12-12' }), '2026-12-12')).toBe('ended')
  })

  it('by the operator: deletion counts from the day it ended', () => {
    expect(subscriptionState(facts({ ended_on: '2026-12-12' }), '2026-12-12')).toEqual({
      status: 'ended',
      coverage_end: '2026-12-24',
      pause_from: '2027-01-08',
      ends_from: '2026-12-12',
      delete_after: '2027-01-11',
    })
  })

  it('by date: deletion counts from coverage_end + 61', () => {
    expect(subscriptionState(facts(), '2027-02-23')).toMatchObject({
      status: 'ended',
      ends_from: '2027-02-23',
      delete_after: '2027-03-25',
    })
  })

  it('an operator end recorded after the date rule already ended it keeps the earlier day', () => {
    expect(subscriptionState(facts({ ended_on: '2027-03-10' }), '2027-03-10')).toMatchObject({
      ends_from: '2027-02-23',
      delete_after: '2027-03-25',
    })
  })
})

describe('dates', () => {
  it('cross month and year ends and leap days', () => {
    // 2028 is a leap year: 2028-02-15 + 15 = 2028-03-01.
    expect(subscriptionState(facts({ trial_ends_at: '2028-02-15' }), '2028-02-29')).toMatchObject({
      status: 'past_due',
      pause_from: '2028-03-01',
    })
    expect(status(facts({ trial_ends_at: '2028-02-15' }), '2028-03-01')).toBe('paused')
  })
})

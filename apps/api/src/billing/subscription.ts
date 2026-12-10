// A shop's subscription facts (SPEC §19.2, §19.4). zuru_app only ever creates
// them, at signup; changing them is the operator's job (B3).
import { sql } from 'kysely'
import type { Tx } from '../db/with-tenant.js'
import { subscriptionState, type SubscriptionState } from '../domain/subscription-status.js'
import { shopToday } from './business-date.js'
import { newReferenceCode } from './reference-code.js'

export const DEFAULT_TRIAL_DAYS = 14
// A collision is ~1 in a million per shop; five tries make failure practically impossible.
const REFERENCE_CODE_ATTEMPTS = 5

type FactsRow = {
  trial_ends_at: string
  paid_until: string | null
  paused_manually_at: Date | null
  pause_reason_public: string | null
  ended_at: Date | null
  free_since: Date | null
  free_until: string | null
}

// The facts as stored in billing_events.before / after.
const factsJson = (row: FactsRow) => ({
  trial_ends_at: row.trial_ends_at,
  paid_until: row.paid_until,
  paused_manually_at: row.paused_manually_at?.toISOString() ?? null,
  pause_reason_public: row.pause_reason_public,
  ended_at: row.ended_at?.toISOString() ?? null,
  free_since: row.free_since?.toISOString() ?? null,
  free_until: row.free_until,
})

// Signup (§19.6): a trial from the shop's business date today, a fresh reference
// code (retried on collision) and a trial_started event, in the signup transaction.
export const startTrial = async (
  trx: Tx,
  tenantId: string,
  trialDays = DEFAULT_TRIAL_DAYS,
  promoterId: string | null = null,
) => {
  for (let attempt = 0; attempt < REFERENCE_CODE_ATTEMPTS; attempt++) {
    const { rows } = await sql<FactsRow & { reference_code: string }>`
      insert into subscriptions (tenant_id, trial_ends_at, reference_code, promoter_id)
      select t.id, ${shopToday('t')} + ${trialDays}::integer, ${newReferenceCode()}, ${promoterId}::uuid
      from tenants t
      where t.id = ${tenantId}
      on conflict (reference_code) do nothing
      returning trial_ends_at::text, paid_until::text, paused_manually_at, pause_reason_public, ended_at,
                free_since, free_until::text, reference_code`.execute(trx)
    const row = rows[0]
    if (!row) continue
    await trx
      .insertInto('billing_events')
      .values({ tenant_id: tenantId, kind: 'trial_started', days: trialDays, after: factsJson(row) })
      .execute()
    return { trial_ends_at: row.trial_ends_at, reference_code: row.reference_code }
  }
  throw new Error('startTrial: no free reference code')
}

export type LoadedSubscription = SubscriptionState & {
  today: string
  // The operator paused or ended it by hand (the reminders leave those to B3).
  paused_manually: boolean
  ended_by_operator: boolean
  reference_code: string
  yearly_offered: boolean
  trial_ends_at: string
  paid_until: string | null
  free_until: string | null
}

// The facts, the shop's business date today, and the status derived from them.
export const loadSubscription = async (trx: Tx, tenantId: string): Promise<LoadedSubscription> => {
  const { rows } = await sql<{
    today: string
    trial_ends_at: string
    paid_until: string | null
    paused_manually: boolean
    ended_on: string | null
    free: boolean
    free_until: string | null
    reference_code: string
    yearly_offered: boolean
  }>`
    select ${shopToday('t')}::text as today,
           s.trial_ends_at::text as trial_ends_at,
           s.paid_until::text as paid_until,
           s.paused_manually_at is not null as paused_manually,
           ((s.ended_at at time zone t.timezone) - make_interval(hours => t.business_day_cutoff_hour))::date::text
             as ended_on,
           s.free_since is not null as free,
           s.free_until::text as free_until,
           s.reference_code,
           s.yearly_offered
    from subscriptions s
    join tenants t on t.id = s.tenant_id
    where s.tenant_id = ${tenantId}`.execute(trx)
  const row = rows[0]
  if (!row) throw new Error('loadSubscription: no subscription row')
  return {
    today: row.today,
    paused_manually: row.paused_manually,
    ended_by_operator: row.ended_on !== null,
    reference_code: row.reference_code,
    yearly_offered: row.yearly_offered,
    trial_ends_at: row.trial_ends_at,
    paid_until: row.paid_until,
    free_until: row.free ? row.free_until : null,
    ...subscriptionState(
      {
        trial_ends_at: row.trial_ends_at,
        paid_until: row.paid_until,
        paused_manually: row.paused_manually,
        ended_on: row.ended_on,
        free: row.free,
        free_until: row.free_until,
      },
      row.today,
    ),
  }
}

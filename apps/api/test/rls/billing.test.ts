// SPEC §19.5 — what zuru_app may and may not do with the billing tables (B1).
// The operator role and its operator_access policies are added and tested in B3.
import { randomBytes, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { FACTORIES } from '../support/factories.js'
import { appPool, inTx, insertRow, RLS_VIOLATION, sqlStateOf } from '../support/pg.js'
import { seedTenant, type SeededTenant } from '../support/seed.js'

const pool = appPool(2)
let a: SeededTenant

beforeAll(async () => {
  a = await seedTenant(pool, 'BILL')
})
afterAll(() => pool.end())

const PERMISSION_DENIED = '42501' // the same SQLSTATE as an RLS violation
const daysFromNow = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)

const columnPrivileges = async (table: string, privilege: 'SELECT' | 'INSERT' | 'UPDATE') => {
  const { rows } = await pool.query<{ column: string }>(
    `select a.attname as column from pg_attribute a
     where a.attrelid = $1::regclass and a.attnum > 0 and not a.attisdropped
       and has_column_privilege('zuru_app', a.attrelid, a.attnum, $2)
     order by a.attname`,
    [table, privilege],
  )
  return rows.map((r) => r.column)
}

describe('billing_events', () => {
  it('zuru_app reads every column except note_internal', async () => {
    expect(await columnPrivileges('billing_events', 'SELECT')).toEqual(
      [
        'actor_operator_id',
        'after',
        'amount',
        'bank_reference',
        'before',
        'claim_id',
        'created_at',
        'days',
        'id',
        'kind',
        'months',
        'paid_on',
        'reason_public',
        'receipt_number',
        'tenant_id',
        'updated_at',
      ].sort(),
    )
    const state = await inTx(pool, a.tenant, (c) =>
      sqlStateOf(c, () => c.query('select note_internal from billing_events')),
    )
    expect(state).toBe(PERMISSION_DENIED)
  })

  it('zuru_app inserts only the trial_started columns and updates none', async () => {
    expect(await columnPrivileges('billing_events', 'INSERT')).toEqual(
      ['after', 'before', 'days', 'id', 'kind', 'reason_public', 'tenant_id'].sort(),
    )
    expect(await columnPrivileges('billing_events', 'UPDATE')).toEqual([])
  })

  it.each([
    'days_added',
    'payment_recorded',
    'paused',
    'resumed',
    'dates_corrected',
    'ended',
    'reactivated',
    'claim_rejected',
  ])('zuru_app cannot insert a %s event', async (kind) => {
    const state = await inTx(pool, a.tenant, (c) =>
      sqlStateOf(c, () => insertRow(c, 'billing_events', { ...FACTORIES.billing_events(a), kind })),
    )
    expect(state).toBe(RLS_VIOLATION)
  })

  it('zuru_app cannot write an internal note or a payment into a trial_started event', async () => {
    for (const extra of [
      { note_internal: 'x' },
      { amount: 120000n },
      { receipt_number: 'ZR-2026-00001' },
      { actor_operator_id: randomUUID() },
    ]) {
      const state = await inTx(pool, a.tenant, (c) =>
        sqlStateOf(c, () => insertRow(c, 'billing_events', { ...FACTORIES.billing_events(a), ...extra })),
      )
      expect(state, Object.keys(extra)[0]).toBe(PERMISSION_DENIED)
    }
  })
})

describe('subscriptions', () => {
  it('zuru_app cannot update the facts, even its own', async () => {
    for (const set of [
      `paid_until = '2099-12-31'`,
      `trial_ends_at = '2099-12-31'`,
      `paused_manually_at = null`,
      `ended_at = null`,
      `yearly_offered = true`,
    ]) {
      const state = await inTx(pool, a.tenant, (c) =>
        sqlStateOf(c, () => c.query(`update subscriptions set ${set} where tenant_id = $1`, [a.tenant])),
      )
      expect(state, set).toBe(PERMISSION_DENIED)
    }
    expect(await columnPrivileges('subscriptions', 'UPDATE')).toEqual([])
  })

  it.each([
    ['paid', { paid_until: daysFromNow(30) }],
    ['paused', { paused_manually_at: new Date() }],
    ['pause reason', { pause_reason_public: 'x' }],
    ['ended', { ended_at: new Date() }],
    ['yearly offered', { yearly_offered: true }],
    ['a trial over 90 days (§20.7)', { trial_ends_at: daysFromNow(93) }],
    ['free', { free_since: new Date() }],
    ['free until a date', { free_since: new Date(), free_until: daysFromNow(90) }],
  ])('zuru_app cannot create a subscription row that is %s', async (_, over) => {
    // A fresh tenant, so the only thing that can fail is the policy.
    const tenant = randomUUID()
    const state = await inTx(pool, tenant, async (c) => {
      await insertRow(c, 'tenants', { id: tenant, name: 'policy probe' })
      return sqlStateOf(c, () =>
        insertRow(c, 'subscriptions', { ...FACTORIES.subscriptions({ tenant, marker: 'x' }), ...over }),
      )
    })
    expect(state).toBe(RLS_VIOLATION)
  })

  it('a signup row with a 90-day trial is accepted (the pilot, §20.7)', async () => {
    const tenant = randomUUID()
    const state = await inTx(pool, tenant, async (c) => {
      await insertRow(c, 'tenants', { id: tenant, name: 'policy probe' })
      return sqlStateOf(c, () =>
        insertRow(c, 'subscriptions', {
          ...FACTORIES.subscriptions({ tenant, marker: 'x' }),
          trial_ends_at: daysFromNow(90),
        }),
      )
    })
    expect(state).toBeNull()
  })
})

describe('payment_claims', () => {
  it('zuru_app creates a claim but never decides one', async () => {
    expect(await columnPrivileges('payment_claims', 'INSERT')).toEqual(
      [
        'amount',
        'created_by_user_id',
        'id',
        'months',
        'proof_media_key',
        'sender_bank',
        'sender_name',
        'tenant_id',
        'transferred_on',
      ].sort(),
    )
    expect(await columnPrivileges('payment_claims', 'UPDATE')).toEqual([])
    for (const extra of [
      { status: 'accepted' },
      { decided_at: new Date() },
      { decided_by_operator_id: randomUUID() },
      { reject_reason_public: 'x' },
    ]) {
      const state = await inTx(pool, a.tenant, (c) =>
        sqlStateOf(c, () => insertRow(c, 'payment_claims', { ...FACTORIES.payment_claims(a), ...extra })),
      )
      expect(state, Object.keys(extra)[0]).toBe(PERMISSION_DENIED)
    }
  })

  it('at most one pending claim per shop', async () => {
    const tenant = await seedTenant(pool, 'CLAIM')
    // The seed already left one pending claim.
    const state = await inTx(pool, tenant.tenant, (c) =>
      sqlStateOf(c, () => insertRow(c, 'payment_claims', FACTORIES.payment_claims(tenant))),
    )
    expect(state).toBe('23505') // unique_violation
  })
})

describe('tenant_daily_stats', () => {
  it('zuru_app may insert and update its own counts, and delete none', async () => {
    const outcome = await inTx(pool, a.tenant, async (c) => {
      const up = await c.query(
        `update tenant_daily_stats set orders_paid = orders_paid + 1 where tenant_id = $1`,
        [a.tenant],
      )
      const del = await sqlStateOf(c, () =>
        c.query('delete from tenant_daily_stats where tenant_id = $1', [a.tenant]),
      )
      return { updated: up.rowCount, del }
    })
    expect(outcome).toEqual({ updated: 1, del: PERMISSION_DENIED })
  })
})

describe('operator system tables', () => {
  it('zuru_app has no privilege on operators, operator_sessions or operator_log', async () => {
    for (const table of ['operators', 'operator_sessions', 'operator_log']) {
      const state = await inTx(pool, null, (c) =>
        sqlStateOf(c, () => c.query(`select count(*) from ${table}`)),
      )
      expect(state, table).toBe(PERMISSION_DENIED)
    }
  })

  it('zuru_app reads invites and may only mark one used', async () => {
    expect(await columnPrivileges('signup_invites', 'UPDATE')).toEqual(['used_at', 'used_by_tenant_id'])
    expect(await columnPrivileges('signup_invites', 'INSERT')).toEqual([])
    const states = await inTx(pool, null, async (c) => ({
      read: await sqlStateOf(c, () => c.query('select id, token_hash, trial_days from signup_invites')),
      insert: await sqlStateOf(c, () =>
        c.query(
          `insert into signup_invites (token_hash, expires_at, created_by_operator_id) values ($1, now(), $2)`,
          [randomBytes(32), randomUUID()],
        ),
      ),
      revoke: await sqlStateOf(c, () => c.query('update signup_invites set revoked_at = null')),
      trialDays: await sqlStateOf(c, () => c.query('update signup_invites set trial_days = 30')),
      delete: await sqlStateOf(c, () => c.query('delete from signup_invites')),
    }))
    expect(states).toEqual({
      read: null,
      insert: PERMISSION_DENIED,
      revoke: PERMISSION_DENIED,
      trialDays: PERMISSION_DENIED,
      delete: PERMISSION_DENIED,
    })
  })
})

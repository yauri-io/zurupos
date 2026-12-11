// SPEC §20.5 at the database: what zuru_app and zuru_operator may do with the
// support tables, column by column. support_grants is a tenant table (the
// generic suites cover its isolation); support_handoffs is a system table.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ownerPool } from '../support/billing.js'
import { appPool, inTx, operatorPool, sqlStateOf } from '../support/pg.js'
import { seedTenant, type SeededTenant } from '../support/seed.js'
import { makeHandoff, makeSupportOperator } from '../support/support-access.js'

const app = appPool(1)
const op = operatorPool(1)
const owner = ownerPool(1)
let a: SeededTenant
const DENIED = '42501'

beforeAll(async () => {
  a = await seedTenant(app, 'SUPA')
  await makeHandoff(op, a.tenant, await makeSupportOperator(owner, 'Op'), 60)
})
afterAll(async () => {
  await Promise.all([app.end(), op.end(), owner.end()])
})

describe('zuru_app on support_handoffs', () => {
  it('reads and marks used; nothing else', async () => {
    const outcome = await inTx(app, null, async (c) => ({
      read: (await c.query('select tenant_id from support_handoffs where tenant_id = $1', [a.tenant]))
        .rowCount,
      used: (await c.query('update support_handoffs set used_at = now() where tenant_id = $1', [a.tenant]))
        .rowCount,
      tenant: await sqlStateOf(c, () =>
        c.query('update support_handoffs set tenant_id = tenant_id where tenant_id = $1', [a.tenant]),
      ),
      expiry: await sqlStateOf(c, () =>
        c.query(`update support_handoffs set expires_at = now() + interval '1 day' where tenant_id = $1`, [
          a.tenant,
        ]),
      ),
      insert: await sqlStateOf(c, () =>
        c.query(
          `insert into support_handoffs (token_hash, tenant_id, operator_id, operator_name, expires_at)
           select token_hash, tenant_id, operator_id, operator_name, expires_at from support_handoffs limit 0`,
        ),
      ),
      del: await sqlStateOf(c, () =>
        c.query('delete from support_handoffs where tenant_id = $1', [a.tenant]),
      ),
    }))
    expect(outcome).toEqual({ read: 1, used: 1, tenant: DENIED, expiry: DENIED, insert: DENIED, del: DENIED })
  })
})

describe('zuru_operator', () => {
  it('reads a grant’s dates only, and never changes a grant', async () => {
    const outcome = await inTx(op, null, async (c) => ({
      dates: await sqlStateOf(c, () =>
        c.query('select tenant_id, expires_at, revoked_at from support_grants'),
      ),
      who: await sqlStateOf(c, () => c.query('select granted_by_user_id from support_grants')),
      upd: await sqlStateOf(c, () => c.query(`update support_grants set expires_at = now()`)),
      ins: await sqlStateOf(c, () =>
        c.query(
          `insert into support_grants (tenant_id, granted_by_user_id, starts_at, expires_at)
           values ($1, $1, now(), now() + interval '1 day')`,
          [a.tenant],
        ),
      ),
    }))
    expect(outcome).toEqual({ dates: null, who: DENIED, upd: DENIED, ins: DENIED })
  })

  it('sees every shop’s grants without a tenant context (operator_access)', async () => {
    const { rows } = await op.query<{ n: number }>(
      'select count(*)::int as n from support_grants where tenant_id = $1',
      [a.tenant],
    )
    expect(rows[0]?.n).toBe(1)
  })

  it('writes and deletes handoffs, but never reads a token hash or who used one', async () => {
    const outcome = await inTx(op, null, async (c) => ({
      hash: await sqlStateOf(c, () => c.query('select token_hash from support_handoffs')),
      used: await sqlStateOf(c, () => c.query('select used_at from support_handoffs')),
      upd: await sqlStateOf(c, () => c.query('update support_handoffs set used_at = now()')),
      del: await sqlStateOf(c, () =>
        c.query(`delete from support_handoffs where expires_at < now() - interval '1 day'`),
      ),
    }))
    expect(outcome).toEqual({ hash: DENIED, used: DENIED, upd: DENIED, del: null })
  })
})

describe('the support role in users and sessions', () => {
  it('a support user has no email, password or PIN; a support session has its grant and operator', async () => {
    const state = await inTx(app, a.tenant, async (c) => ({
      withPin: await sqlStateOf(c, () =>
        c.query(
          `insert into users (tenant_id, name, role, pin_hash) values ($1, 'Zuru Support', 'support', 'x')`,
          [a.tenant],
        ),
      ),
      staffWithoutPin: await sqlStateOf(c, () =>
        c.query(`insert into users (tenant_id, name, role, pin_hash) values ($1, 'Kasir', 'cashier', null)`, [
          a.tenant,
        ]),
      ),
    }))
    expect(state).toEqual({ withPin: '23514', staffWithoutPin: '23514' })
    const session = await inTx(app, a.tenant, (c) =>
      sqlStateOf(c, () =>
        c.query(
          `insert into sessions (tenant_id, user_id, kind, token_hash, expires_at)
           select $1, id, 'support', decode(repeat('ab', 32), 'hex'), now() + interval '1 hour' from users limit 1`,
          [a.tenant],
        ),
      ),
    )
    expect(session).toBe('23514')
  })
})

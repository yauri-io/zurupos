// SPEC §19.5 — zuru_operator, the operator console's role (B3, D-104). It reads
// billing facts, owner contacts and usage counts across shops, changes only the
// billing facts and decisions, and never reaches orders, menus, stock or staff.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { TENANT_TABLES } from '../support/factories.js'
import { appPool, inTx, operatorPool, sqlStateOf } from '../support/pg.js'
import { seedTenant, type SeededTenant } from '../support/seed.js'

const app = appPool(2)
const op = operatorPool(2)
let a: SeededTenant
let b: SeededTenant

beforeAll(async () => {
  a = await seedTenant(app, 'OPA')
  b = await seedTenant(app, 'OPB')
})
afterAll(async () => {
  await app.end()
  await op.end()
})

const PERMISSION_DENIED = '42501'
type Priv = 'SELECT' | 'INSERT' | 'UPDATE'
// Columns per privilege, or 'all'. Every table not listed: nothing at all.
const ALLOWLIST: Record<string, Partial<Record<Priv, 'all' | string[]>>> = {
  tenants: { SELECT: ['business_day_cutoff_hour', 'created_at', 'id', 'name', 'phone', 'timezone'] },
  users: { SELECT: ['email', 'id', 'is_active', 'locale', 'name', 'role', 'tenant_id'] },
  subscriptions: { SELECT: 'all', UPDATE: 'all' },
  payment_claims: { SELECT: 'all', UPDATE: 'all' },
  billing_events: { SELECT: 'all', INSERT: 'all' },
  tenant_daily_stats: { SELECT: 'all' },
  menu_profiles: { SELECT: ['is_published', 'tenant_id'], UPDATE: ['is_published'] },
  outbox: { INSERT: 'all' },
  operators: { SELECT: 'all', UPDATE: 'all' },
  operator_sessions: { SELECT: 'all', INSERT: 'all', UPDATE: 'all' },
  signup_invites: { SELECT: 'all', INSERT: 'all', UPDATE: 'all' },
  receipt_counters: { SELECT: 'all', INSERT: 'all', UPDATE: 'all' },
  operator_log: { SELECT: 'all', INSERT: 'all' },
  operator_digest_runs: { SELECT: 'all', INSERT: 'all' },
  // S1 (SPEC §20.5): the grant's dates; handoffs written and cleaned up (the
  // cleanup's WHERE needs expires_at, D-106).
  support_grants: { SELECT: ['expires_at', 'revoked_at', 'tenant_id'] },
  support_handoffs: { SELECT: ['expires_at'], INSERT: 'all' },
}

describe('the role', () => {
  it('is not superuser, has no BYPASSRLS, owns nothing, is in no role, creates nothing', async () => {
    const { rows } = await op.query(`
      select r.rolsuper, r.rolbypassrls, r.rolcreaterole, r.rolcreatedb,
             pg_has_role(r.oid, 'zuru_owner', 'MEMBER') as owner_member,
             (select count(*) from pg_auth_members m where m.member = r.oid)::int as memberships,
             ((select count(*) from pg_class where relowner = r.oid)
               + (select count(*) from pg_proc where proowner = r.oid)
               + (select count(*) from pg_namespace where nspowner = r.oid))::int as owned,
             has_schema_privilege(r.oid, 'public', 'CREATE') as create_public,
             has_schema_privilege(r.oid, 'auth', 'CREATE') as create_auth,
             has_schema_privilege(r.oid, 'auth', 'USAGE') as auth_usage
      from pg_roles r where r.rolname = current_user`)
    expect(rows[0]).toEqual({
      rolsuper: false,
      rolbypassrls: false,
      rolcreaterole: false,
      rolcreatedb: false,
      owner_member: false,
      memberships: 0,
      owned: 0,
      create_public: false,
      create_auth: false,
      auth_usage: false,
    })
  })
})

describe('grants equal the §19.5 allowlist, column by column', () => {
  it('every table in public', async () => {
    const { rows } = await op.query<{ table: string; priv: Priv; columns: string[]; total: number }>(`
      select c.relname as table, p.priv,
             array(select a.attname::text from pg_attribute a
                   where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
                     and has_column_privilege(c.oid, a.attnum, p.priv)
                   order by a.attname) as columns,
             (select count(*) from pg_attribute a
              where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped)::int as total
      from pg_class c, (values ('SELECT'), ('INSERT'), ('UPDATE')) p(priv)
      where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
      order by 1, 2`)
    const actual: Record<string, Partial<Record<Priv, 'all' | string[]>>> = {}
    for (const r of rows) {
      if (r.columns.length === 0) continue
      actual[r.table] = { ...actual[r.table], [r.priv]: r.columns.length === r.total ? 'all' : r.columns }
    }
    expect(actual).toEqual(ALLOWLIST)
  })

  it('no DELETE or TRUNCATE anywhere but old handoffs, and no function to execute in auth', async () => {
    const { rows } = await op.query(`
      select c.relname, has_table_privilege(c.oid, 'DELETE') as del, has_table_privilege(c.oid, 'TRUNCATE') as trunc
      from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
        and (has_table_privilege(c.oid, 'DELETE') or has_table_privilege(c.oid, 'TRUNCATE'))`)
    // SPEC §20.5: the handoff cleanup, a system table holding no shop data.
    expect(rows).toEqual([{ relname: 'support_handoffs', del: true, trunc: false }])
    const fns = await op.query(`
      select p.proname from pg_proc p where p.pronamespace = 'auth'::regnamespace
        and has_function_privilege(p.oid, 'EXECUTE')`)
    expect(fns.rows).toEqual([])
  })

  it.each([
    'orders',
    'order_lines',
    'order_line_modifiers',
    'payments',
    'stock_movements',
    'ingredients',
    'items',
    'audit_log',
    'sessions',
  ])('%s: no privilege at all', async (table) => {
    const state = await inTx(op, null, (c) => sqlStateOf(c, () => c.query(`select count(*) from ${table}`)))
    expect(state).toBe(PERMISSION_DENIED)
  })
})

describe('operator_access policies', () => {
  it('exist only on the tables the operator may touch', async () => {
    const { rows } = await op.query<{ table: string }>(`
      select tablename as table from pg_policies
      where schemaname = 'public' and 'zuru_operator' = any (roles) order by 1`)
    expect(rows.map((r) => r.table)).toEqual([
      'billing_events',
      'menu_profiles',
      'payment_claims',
      'subscriptions',
      'support_grants',
      'tenant_daily_stats',
      'tenants',
      'users',
    ])
  })

  it('every other tenant table stays empty to the operator, granted or not', async () => {
    const touched = [
      'billing_events',
      'menu_profiles',
      'payment_claims',
      'subscriptions',
      'support_grants',
      'tenant_daily_stats',
      'tenants',
      'users',
    ]
    for (const table of TENANT_TABLES.filter((t) => !touched.includes(t))) {
      const state = await inTx(op, null, (c) =>
        sqlStateOf(c, () => c.query(`select 1 from ${table} limit 1`)),
      )
      expect(state, table).toBe(PERMISSION_DENIED)
    }
  })
})

describe('what it sees and changes', () => {
  it('reads every shop’s billing facts, events and counts, without a tenant context', async () => {
    for (const table of ['subscriptions', 'billing_events', 'payment_claims', 'tenant_daily_stats']) {
      const { rows } = await op.query<{ n: number }>(
        `select count(distinct tenant_id)::int as n from ${table} where tenant_id = any($1)`,
        [[a.tenant, b.tenant]],
      )
      expect(rows[0]?.n, table).toBe(2)
    }
  })

  it('sees owners only, and only their contact columns', async () => {
    // The seeds' only user is a cashier: invisible.
    const { rows } = await op.query('select id from users where tenant_id = any($1)', [[a.tenant, b.tenant]])
    expect(rows).toEqual([])
    const state = await inTx(op, null, (c) => sqlStateOf(c, () => c.query('select pin_hash from users')))
    expect(state).toBe(PERMISSION_DENIED)
    const tenants = await inTx(op, null, (c) => sqlStateOf(c, () => c.query('select tax_bps from tenants')))
    expect(tenants).toBe(PERMISSION_DENIED)
  })

  it('reads billing_events.note_internal, which zuru_app cannot', async () => {
    const { rows } = await op.query('select note_internal from billing_events where tenant_id = $1', [
      a.tenant,
    ])
    expect(rows.length).toBeGreaterThan(0)
  })

  it('may switch a menu off but never on, and never read its content', async () => {
    const outcome = await inTx(op, null, async (c) => ({
      off: (await c.query('update menu_profiles set is_published = false where tenant_id = $1', [a.tenant]))
        .rowCount,
      on: await sqlStateOf(c, () =>
        c.query('update menu_profiles set is_published = true where tenant_id = $1', [a.tenant]),
      ),
      read: await sqlStateOf(c, () => c.query('select description from menu_profiles')),
      other: await sqlStateOf(c, () =>
        c.query(`update menu_profiles set published_at = now() where tenant_id = $1`, [a.tenant]),
      ),
    }))
    expect(outcome).toEqual({
      off: 1,
      on: PERMISSION_DENIED,
      read: PERMISSION_DENIED,
      other: PERMISSION_DENIED,
    })
  })

  it('can neither delete billing events nor rewrite them', async () => {
    const outcome = await inTx(op, null, async (c) => ({
      del: await sqlStateOf(c, () => c.query('delete from billing_events where tenant_id = $1', [a.tenant])),
      upd: await sqlStateOf(c, () =>
        c.query(`update billing_events set reason_public = 'x' where tenant_id = $1`, [a.tenant]),
      ),
    }))
    expect(outcome).toEqual({ del: PERMISSION_DENIED, upd: PERMISSION_DENIED })
  })
})

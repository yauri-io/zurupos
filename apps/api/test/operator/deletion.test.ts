// Deleting an ended shop's data (SPEC §19.8, D-094): refused until
// delete_after has passed, then no row of the shop is left in any table with a
// tenant_id, its media objects are gone, another shop is untouched, and
// operator_log keeps the record.
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createDb } from '../../src/db/kysely.js'
import type { DB } from '../../src/db/types.js'
import { createPrivateStore } from '../../src/media/create-private-store.js'
import { deleteTenant, deletionOrder } from '../../src/operator/deletion.js'
import { createTestApp, signupShop, type TestApp } from '../support/app.js'
import { ownerPool, setFacts } from '../support/billing.js'
import { TENANT_TABLES } from '../support/factories.js'
import { recordingStore } from '../support/media.js'
import { ignoreIdleError, inTx } from '../support/pg.js'
import { seedRowsForTenant } from '../support/seed.js'
import { appPool } from '../support/pg.js'
import { createOpsApp, makeOperator, type OpsApp } from '../support/operator.js'
import type { Kysely } from 'kysely'

let t: TestApp
let ops: OpsApp
let ownerDb: Kysely<DB>
let operatorId: string
const owner = ownerPool()
const app = appPool(2)

beforeAll(async () => {
  t = await createTestApp()
  ops = await createOpsApp()
  ownerDb = createDb(process.env['TEST_MIGRATION_DATABASE_URL'] ?? '', 2, ignoreIdleError)
  const op = await makeOperator(owner, ops.config)
  operatorId =
    (await owner.query<{ id: string }>(`select id from operators where email = $1`, [op.email])).rows[0]
      ?.id ?? ''
})
afterAll(async () => {
  await t.close()
  await ops.close()
  await ownerDb.destroy()
  await owner.end()
  await app.end()
})

// Rows of the shop in every table with a tenant_id, in its own context.
const rowsLeft = async (tenantId: string) => {
  const tables = await deletionOrder(ownerDb)
  return inTx(owner, tenantId, async (c) => {
    const left: Record<string, number> = {}
    for (const table of [...tables, 'operator_log']) {
      const col = table === 'tenants' ? 'id' : 'tenant_id'
      const { rows } = await c.query<{ n: number }>(
        `select count(*)::int as n from ${table} where ${col} = $1`,
        [tenantId],
      )
      if ((rows[0]?.n ?? 0) > 0) left[table] = rows[0]?.n ?? 0
    }
    return left
  })
}

const endedShop = async (label: string, endedDaysAgo: number) => {
  const shop = await signupShop(t.app, label)
  await seedRowsForTenant(app, shop.tenantId, shop.marker)
  await setFacts(owner, shop.tenantId, { ended_at: new Date(Date.now() - endedDaysAgo * 86_400_000) })
  return shop
}

describe('deleteTenant', () => {
  it('covers every tenant table the tests know about', async () => {
    const order = await deletionOrder(ownerDb)
    expect([...order].sort()).toEqual(expect.arrayContaining([...TENANT_TABLES].sort()))
    expect(order).not.toContain('operator_log')
    // Children before parents: tenants last.
    expect(order.at(-1)).toBe('tenants')
  })

  it('refuses while the shop is open or still inside its 30 days', async () => {
    const open = await signupShop(t.app, 'del-open')
    const opts = {
      media: recordingStore(),
      privateMedia: createPrivateStore(ops.config.privateMedia),
      operatorId,
    }
    await expect(deleteTenant(ownerDb, open.tenantId, opts)).rejects.toThrow(/is trial/)
    const recent = await endedShop('del-recent', 29)
    await expect(deleteTenant(ownerDb, recent.tenantId, opts)).rejects.toThrow(/deletable after/)
    expect(Object.keys(await rowsLeft(recent.tenantId))).toEqual(
      expect.arrayContaining(['tenants', 'orders']),
    )
  })

  it('leaves no row of the shop in any table, and nothing of another shop is touched', async () => {
    const other = await signupShop(t.app, 'del-other')
    await seedRowsForTenant(app, other.tenantId, other.marker)
    const before = await rowsLeft(other.tenantId)
    const shop = await endedShop('del-gone', 40)
    const media = recordingStore()
    const result = await deleteTenant(ownerDb, shop.tenantId, {
      media,
      privateMedia: createPrivateStore(ops.config.privateMedia),
      operatorId,
    })
    expect(result.tables['tenants']).toBe(1)
    expect(await rowsLeft(shop.tenantId)).toEqual({ operator_log: 1 })
    expect(await rowsLeft(other.tenantId)).toEqual(before)
    const log = await sql<{ action: string; tenant_name: string }>`
      select action, tenant_name from operator_log where tenant_id = ${shop.tenantId}`.execute(ownerDb)
    expect(log.rows).toEqual([{ action: 'shop_deleted', tenant_name: `${shop.marker} shop` }])
    // The shop's sign-in is gone with it.
    const login = await t.app.inject({
      method: 'POST',
      url: '/v1/auth/login',
      headers: { 'x-requested-with': 'zuru', origin: 'http://localhost:3000' },
      payload: { email: shop.owner.email, password: shop.owner.password },
    })
    expect(login.statusCode).toBe(401)
  })

  it('--force deletes early and says so in the log', async () => {
    const shop = await signupShop(t.app, 'del-force')
    await deleteTenant(ownerDb, shop.tenantId, {
      media: recordingStore(),
      privateMedia: createPrivateStore(ops.config.privateMedia),
      operatorId,
      force: true,
    })
    expect(await rowsLeft(shop.tenantId)).toEqual({ operator_log: 1 })
    const { rows } = await owner.query(
      `select data->>'forced' as forced from operator_log where tenant_id = $1`,
      [shop.tenantId],
    )
    expect(rows).toEqual([{ forced: 'true' }])
  })
})

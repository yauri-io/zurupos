// Operator jobs (SPEC §19.7, §19.8): digests are sent once per period however
// many passes run, a quiet day sends nothing, and receipt photos go 90 days
// after their claim is decided.
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createPrivateStore } from '../../src/media/create-private-store.js'
import { privateKey } from '../../src/media/private-store.js'
import { deleteOldProofs } from '../../src/operator/jobs/proof-cleanup.js'
import { dueDigests, jakarta, runDigests } from '../../src/operator/jobs/digest.js'
import { digestHasWork } from '../../src/outbox/templates/operator-digest.js'
import { ownerPool } from '../support/billing.js'
import { inTx } from '../support/pg.js'
import { createOpsApp, makeOperator, type OpsApp } from '../support/operator.js'

let ops: OpsApp
const owner = ownerPool()

beforeAll(async () => {
  ops = await createOpsApp()
})
afterAll(async () => {
  await ops.close()
  await owner.end()
})

describe('digest timing', () => {
  it('is due from 08:00 Jakarta, with the weekly one on Mondays', () => {
    // 2026-12-14 is a Monday. 00:59Z = 07:59 WIB, 01:00Z = 08:00 WIB.
    expect(dueDigests(new Date('2026-12-14T00:59:00Z'))).toEqual([])
    expect(dueDigests(new Date('2026-12-14T01:00:00Z'))).toEqual(['daily', 'weekly'])
    expect(dueDigests(new Date('2026-12-15T16:59:00Z'))).toEqual(['daily'])
    // 17:00Z is already the next Jakarta day (00:00 WIB), before 08:00.
    expect(dueDigests(new Date('2026-12-15T17:00:00Z'))).toEqual([])
    expect(jakarta(new Date('2026-12-15T17:00:00Z')).date).toBe('2026-12-16')
  })

  it('a daily digest with nothing to act on is not sent', () => {
    const quiet = {
      kind: 'daily' as const,
      day: '2026-12-15',
      link: 'x',
      counts: {},
      paidThisMonth: { shops: 0, rupiah: 0 },
      claimsWaiting: 0,
      pausingTomorrow: [],
      dueForDeletion: [],
      goneQuiet: [],
    }
    expect(digestHasWork(quiet)).toBe(false)
    expect(digestHasWork({ ...quiet, claimsWaiting: 1 })).toBe(true)
  })
})

describe('runDigests', () => {
  // A Monday far from any other test's date, so the period is ours alone.
  const monday = new Date('2031-03-03T02:00:00Z')
  const to = `ops-${randomUUID().slice(0, 8)}@zurupos.test`
  const sent = () =>
    owner.query<{ subject: string }>(
      `select subject from outbox where kind = 'operator_digest' and $1 = any(to_addresses) order by subject`,
      [to],
    )

  it('sends each period once, however many passes run', async () => {
    await owner.query(`delete from operator_digest_runs where period_start = '2031-03-03'`)
    const opts = { now: monday, to, link: 'https://ops.zurupos.test' }
    const [a, b] = await Promise.all([runDigests(ops.db, opts), runDigests(ops.db, opts)])
    const third = await runDigests(ops.db, opts)
    expect(third).toEqual({ sent: 0, quiet: 0, already: 2 })
    expect(a.sent + b.sent + a.quiet + b.quiet).toBe(2)
    expect((await sent()).rows.some((r) => r.subject.includes('minggu ini'))).toBe(true)
    const tenantless = await owner.query<{ n: number }>(
      `select count(*)::int as n from outbox where kind = 'operator_digest' and tenant_id is not null`,
    )
    expect(tenantless.rows[0]?.n).toBe(0)
  })

  it('without OPERATOR_EMAIL nothing is claimed', async () => {
    expect(await runDigests(ops.db, { now: new Date('2031-03-04T02:00:00Z'), to: null, link: 'x' })).toEqual({
      sent: 0,
      quiet: 0,
      already: 0,
    })
    const { rows } = await owner.query(`select 1 from operator_digest_runs where period_start = '2031-03-04'`)
    expect(rows).toEqual([])
  })
})

describe('receipt photo cleanup', () => {
  it('deletes the photo 90 days after the decision, not before, and not undecided ones', async () => {
    const store = createPrivateStore(ops.config.privateMedia)
    const t = await ops.db
      .selectFrom('users')
      .select(['tenant_id', 'id as user_id'])
      .where('role', '=', 'owner')
      .where((eb) =>
        eb.not(
          eb.exists(
            eb
              .selectFrom('payment_claims as c')
              .whereRef('c.tenant_id', '=', 'users.tenant_id')
              .where('c.status', '=', 'pending'),
          ),
        ),
      )
      .executeTakeFirst()
    if (!t) throw new Error('needs one shop')
    const op = await makeOperator(owner, ops.config)
    const opId = (await owner.query<{ id: string }>(`select id from operators where email = $1`, [op.email]))
      .rows[0]?.id
    const make = async (decidedDaysAgo: number | null) => {
      const key = randomUUID().replaceAll('-', '')
      await store.put(privateKey(key), Buffer.from('RIFF0000WEBPVP8 '))
      const { rows } = await inTx(owner, t.tenant_id, (c) =>
        c.query<{ id: string }>(
          `insert into payment_claims (tenant_id, months, amount, transferred_on, sender_name, sender_bank,
           proof_media_key, status, reject_reason_public, decided_at, created_by_user_id, decided_by_operator_id)
         values ($1, 1, 120000, current_date, 'x', 'BCA', $2, $3, $4, $5, $6, $7) returning id`,
          [
            t.tenant_id,
            key,
            decidedDaysAgo === null ? 'pending' : 'rejected',
            decidedDaysAgo === null ? null : 'Tidak ditemukan',
            decidedDaysAgo === null ? null : new Date(Date.now() - decidedDaysAgo * 86_400_000),
            t.user_id,
            decidedDaysAgo === null ? null : opId,
          ],
        ),
      )
      return { id: rows[0]?.id ?? '', key }
    }
    // Only one pending claim per shop; decided ones first.
    const old = await make(91)
    const recent = await make(89)
    await deleteOldProofs(ops.db, store)
    const keyOf = async (id: string) =>
      (
        await ops.db
          .selectFrom('payment_claims')
          .select('proof_media_key as k')
          .where('id', '=', id)
          .executeTakeFirst()
      )?.k
    expect(await keyOf(old.id)).toBeNull()
    expect(await store.get(privateKey(old.key))).toBeNull()
    expect(await keyOf(recent.id)).toBe(recent.key)
    expect(await store.get(privateKey(recent.key))).not.toBeNull()
  })
})

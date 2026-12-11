// operator-rename (S1 review): sets the name shops see, and nothing else.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createDb } from '../../src/db/kysely.js'
import type { DB } from '../../src/db/types.js'
import { renameOperator } from '../../src/operator/accounts.js'
import { ownerPool } from '../support/billing.js'
import { createOpsApp, makeOperator, type Operator, type OpsApp } from '../support/operator.js'
import type { Kysely } from 'kysely'

const owner = ownerPool()
let ops: OpsApp
let ownerDb: Kysely<DB>
let who: Operator

const row = async (email: string) =>
  (
    await owner.query<{ name: string | null; password_hash: string; totp_secret_enc: Buffer }>(
      'select name, password_hash, totp_secret_enc from operators where email = $1',
      [email],
    )
  ).rows[0]

beforeAll(async () => {
  ops = await createOpsApp()
  ownerDb = createDb(process.env['TEST_MIGRATION_DATABASE_URL'] ?? '', 1, () => {})
  who = await makeOperator(owner, ops.config)
})
afterAll(async () => {
  await ownerDb.destroy()
  await ops.close()
  await owner.end()
})

describe('renameOperator', () => {
  it('sets the name and keeps the password and authenticator key', async () => {
    const before = await row(who.email)
    expect(await renameOperator(ownerDb, ` ${who.email.toUpperCase()} `, '  Dewi Lestari ')).toBe('renamed')
    const after = await row(who.email)
    expect(after?.name).toBe('Dewi Lestari')
    expect(after?.password_hash).toBe(before?.password_hash)
    expect(after?.totp_secret_enc.equals(before?.totp_secret_enc ?? Buffer.alloc(0))).toBe(true)
  })

  it('refuses an empty or too long name, and an unknown email', async () => {
    expect(await renameOperator(ownerDb, who.email, '   ')).toBe('invalid_name')
    expect(await renameOperator(ownerDb, who.email, 'x'.repeat(81))).toBe('invalid_name')
    expect(await renameOperator(ownerDb, 'nobody@zurupos.test', 'Siapa')).toBe('unknown_email')
    expect((await row(who.email))?.name).toBe('Dewi Lestari')
  })
})

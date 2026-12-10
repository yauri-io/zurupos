// Deletes a shop's data once its delete_after has passed (SPEC §19.8, D-094).
// Runs as the migration role, never from the console:
//   OWNER_DATABASE_URL=… node dist/operator/cli/delete-shop.js <tenant-id> <operator-email> [--force]
// The console lists the shops that are due; `deploy/ops.sh delete-shop` wraps this.
import { loadMedia, loadPrivateMedia, required } from '../../config/env.js'
import { createDb } from '../../db/kysely.js'
import { createMediaStore } from '../../media/create-store.js'
import { createPrivateStore } from '../../media/create-private-store.js'
import { deleteTenant } from '../deletion.js'

const [tenantId, email] = process.argv.slice(2)
const force = process.argv.includes('--force')
if (!tenantId || !/^[0-9a-f-]{36}$/.test(tenantId) || !email) {
  console.error('Usage: delete-shop.js <tenant-id> <operator-email> [--force]')
  process.exit(2)
}
const media = loadMedia(process.env)
const db = createDb(required(process.env, 'OWNER_DATABASE_URL'), 1, () => {})
try {
  const op = await db
    .selectFrom('operators')
    .select('id')
    .where('email', '=', email.toLowerCase())
    .executeTakeFirst()
  if (!op) throw new Error(`No operator ${email}`)
  const result = await deleteTenant(db, tenantId, {
    media: createMediaStore(media),
    privateMedia: createPrivateStore(loadPrivateMedia(process.env, media)),
    operatorId: op.id,
    force,
  })
  console.log(`Deleted ${result.name} (${result.tenantId}):`)
  for (const [table, n] of Object.entries(result.tables)) if (n > 0) console.log(`  ${table}: ${n}`)
} finally {
  await db.destroy()
}

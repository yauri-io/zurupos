// The operator entrypoint (`pnpm --filter @zurupos/api operator`, SPEC §19.8):
// the operator API, plus its two jobs every OPERATOR_JOB_POLL_MS (digests and
// the 90-day receipt photo deletion). Connects as zuru_operator, with the same
// startup role guard as the API (D-024).
import { createDb, idleErrorFields } from '../db/kysely.js'
import { assertSafeDbRole } from '../db/role-guard.js'
import { createPrivateStore } from '../media/create-private-store.js'
import { buildOperatorApp } from './app.js'
import { loadOperatorConfig } from './config.js'
import { runDigests } from './jobs/digest.js'
import { deleteOldProofs } from './jobs/proof-cleanup.js'
import { deleteOldHandoffs } from './modules/support/queries.js'

const config = loadOperatorConfig()
let logIdleError = (err: Error) => {
  console.error('database connection lost:', err.message)
}
const db = createDb(config.databaseUrl, config.databasePoolMax, (err) => {
  logIdleError(err)
})
try {
  await assertSafeDbRole(db)
} catch (err) {
  await db.destroy()
  throw err
}
const privateMedia = createPrivateStore(config.privateMedia)
const app = await buildOperatorApp({ config, db, privateMedia })
logIdleError = (err) => {
  app.log.warn(idleErrorFields(err), 'database connection lost; reconnecting on the next query')
}

const jobs = async () => {
  try {
    const digests = await runDigests(db, { now: new Date(), to: config.digestEmail, link: config.origin })
    if (digests.sent > 0) app.log.info(digests, 'operator digests')
    const proofs = await deleteOldProofs(db, privateMedia)
    if (proofs > 0) app.log.info({ proofs }, 'old receipt photos deleted')
    const handoffs = await deleteOldHandoffs(db)
    if (handoffs > 0) app.log.info({ handoffs }, 'old support handoffs deleted')
  } catch (err) {
    app.log.error({ err }, 'operator jobs failed')
  }
}
const timer = setInterval(() => void jobs(), config.jobPollMs)
void jobs()

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'shutting down')
  clearInterval(timer)
  await app.close()
  await db.destroy()
  process.exit(0)
}
process.on('SIGINT', () => void shutdown('SIGINT'))
process.on('SIGTERM', () => void shutdown('SIGTERM'))

await app.listen({ host: config.host, port: config.port })

// The operator entrypoint (`pnpm --filter @zurupos/api operator`, SPEC §19.8):
// the operator API. Connects as zuru_operator, with the same startup role
// guard as the API (D-024).
import { createDb, idleErrorFields } from '../db/kysely.js'
import { assertSafeDbRole } from '../db/role-guard.js'
import { createPrivateStore } from '../media/create-private-store.js'
import { buildOperatorApp } from './app.js'
import { loadOperatorConfig } from './config.js'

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

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'shutting down')
  await app.close()
  await db.destroy()
  process.exit(0)
}
process.on('SIGINT', () => void shutdown('SIGINT'))
process.on('SIGTERM', () => void shutdown('SIGTERM'))

await app.listen({ host: config.host, port: config.port })

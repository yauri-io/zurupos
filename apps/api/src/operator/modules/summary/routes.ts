import type { Kysely } from 'kysely'
import type { DB } from '../../../db/types.js'
import type { App } from '../../../http/types.js'
import { summary } from './service.js'

export const summaryRoutes = async (app: App, { db }: { db: Kysely<DB> }) => {
  app.get('/summary', { schema: { tags: ['operator'] } }, async () => summary(db))
}

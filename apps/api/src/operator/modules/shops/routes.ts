// Toko, Detail toko and the actions (SPEC §19.8).
import type { Kysely } from 'kysely'
import type { Static, TSchema } from 'typebox'
import type { DB } from '../../../db/types.js'
import type { App } from '../../../http/types.js'
import type { OperatorConfig } from '../../config.js'
import { requireOperator } from '../../context.js'
import * as actions from './actions.js'
import * as s from './schemas.js'
import * as service from './service.js'

const tags = ['operator']

export const shopRoutes = async (app: App, { db, config }: { db: Kysely<DB>; config: OperatorConfig }) => {
  const ctx = (request: Parameters<typeof requireOperator>[0]) => ({
    db,
    config,
    operatorId: requireOperator(request).operatorId,
  })
  const detail = (id: string) => service.shopDetail(db, id)

  app.get('/shops', { schema: { tags, querystring: s.ShopQuery } }, async (request) => ({
    shops: await service.listShops(db, request.query),
  }))
  app.get('/shops/:id', { schema: { tags, params: s.ShopParams } }, async (request) =>
    detail(request.params.id),
  )

  const post = <T extends TSchema>(
    path: string,
    body: T,
    run: (c: ReturnType<typeof ctx>, id: string, b: Static<T>) => Promise<unknown>,
  ) =>
    app.post(path, { schema: { tags, params: s.ShopParams, body } }, async (request) => {
      const { id } = request.params
      // The schema above validated it as T.
      await run(ctx(request), id, request.body as Static<T>)
      return detail(id)
    })

  post('/shops/:id/add-days', s.AddDaysBody, actions.addFreeDays)
  post('/shops/:id/record-payment', s.RecordPaymentBody, actions.recordPayment)
  post('/shops/:id/pause', s.ReasonBody, actions.pause)
  post('/shops/:id/resume', s.OptionalReasonBody, actions.resume)
  post('/shops/:id/correct-dates', s.CorrectDatesBody, actions.correctDates)
  post('/shops/:id/end', s.EndBody, actions.end)
  post('/shops/:id/free', s.FreeBody, actions.makeFree)
  post('/shops/:id/end-free', s.OptionalReasonBody, actions.endFree)
  post('/shops/:id/yearly', s.YearlyBody, (c, id, b) => actions.setYearlyOffer(c, id, b.offered))
  post('/shops/:id/unpublish-menu', s.ObjEmpty, (c, id) => actions.unpublishMenu(c, id))
}

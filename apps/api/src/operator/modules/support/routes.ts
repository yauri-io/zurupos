// The shop detail's support card (SPEC §20.5): *Buka toko*, *Minta akses* /
// *Minta perpanjangan*, and the grant history.
import type { Kysely } from 'kysely'
import { Type } from 'typebox'
import type { DB } from '../../../db/types.js'
import type { App } from '../../../http/types.js'
import type { OperatorConfig } from '../../config.js'
import { requireOperator } from '../../context.js'
import { ObjEmpty, ShopParams } from '../shops/schemas.js'
import * as service from './service.js'

const tags = ['operator']

export const supportRoutes = async (app: App, { db, config }: { db: Kysely<DB>; config: OperatorConfig }) => {
  const ctx = (request: Parameters<typeof requireOperator>[0]) => ({
    db,
    config,
    operatorId: requireOperator(request).operatorId,
  })

  app.post(
    '/shops/:id/support/open',
    {
      schema: {
        tags,
        params: ShopParams,
        body: ObjEmpty,
        response: { 200: Type.Object({ url: Type.String() }) },
      },
    },
    async (request) => service.openShop(ctx(request), request.params.id),
  )

  app.post(
    '/shops/:id/support/request',
    {
      schema: {
        tags,
        params: ShopParams,
        body: ObjEmpty,
        response: { 200: Type.Object({ link: Type.String() }) },
      },
    },
    async (request) => service.requestAccess(ctx(request), request.params.id),
  )
}

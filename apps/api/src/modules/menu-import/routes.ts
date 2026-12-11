// Menu import (SPEC §20.6): template, export, preview, apply. menu.manage:
// owner, manager and Zuru support.
import multipart from '@fastify/multipart'
import type { Config } from '../../config/env.js'
import { requireAuth } from '../../http/require-auth.js'
import type { App } from '../../http/types.js'
import type { MediaStore } from '../../media/store.js'
import { IMPORT_LIMITS, readImportFile } from './read-upload.js'
import { ApplyResponse, IMPORT_CONSUMES, PreviewResponse, XLSX_TYPE } from './schemas.js'
import * as service from './service.js'

const tags = ['menu-import']
const MANAGE = { auth: 'user', permission: 'menu.manage' } as const

export const menuImportRoutes = async (
  app: App,
  { config, media }: { config: Config; media: MediaStore },
) => {
  const deps: service.ImportDeps = { config, store: media }
  await app.register(multipart, { limits: IMPORT_LIMITS })

  app.get(
    '/menu-import/template',
    { config: MANAGE, schema: { tags, produces: [XLSX_TYPE] } },
    async (_request, reply) =>
      reply
        .header('content-type', XLSX_TYPE)
        .header('content-disposition', 'attachment; filename="template-menu-zuru.xlsx"')
        .header('cache-control', 'no-store')
        .send(service.template()),
  )

  app.get(
    '/menu-import/export',
    { config: MANAGE, schema: { tags, produces: [XLSX_TYPE] } },
    async (request, reply) => {
      const file = await request.tenantTx((trx) => service.exportMenu(trx, requireAuth(request.auth)))
      return reply
        .header('content-type', XLSX_TYPE)
        .header('content-disposition', 'attachment; filename="menu-zuru.xlsx"')
        .header('cache-control', 'no-store')
        .send(file)
    },
  )

  app.post(
    '/menu-import/preview',
    { config: MANAGE, schema: { tags, consumes: IMPORT_CONSUMES, response: { 200: PreviewResponse } } },
    async (request) => {
      const file = await readImportFile(request)
      return request.tenantTx((trx) => service.preview(trx, requireAuth(request.auth), file))
    },
  )

  app.post(
    '/menu-import/apply',
    { config: MANAGE, schema: { tags, consumes: IMPORT_CONSUMES, response: { 200: ApplyResponse } } },
    async (request) => {
      const file = await readImportFile(request)
      return request.tenantTx((trx) => service.apply(trx, requireAuth(request.auth), deps, file))
    },
  )
}

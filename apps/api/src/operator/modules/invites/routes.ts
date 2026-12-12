// Undangan and *Daftarkan toko* (SPEC §19.6, §19.8, §20.7).
import type { Kysely } from 'kysely'
import type { DB } from '../../../db/types.js'
import type { App } from '../../../http/types.js'
import type { OperatorConfig } from '../../config.js'
import { requireOperator } from '../../context.js'
import { CreateBody, EmailBody, Params } from './schemas.js'
import * as service from './service.js'

const tags = ['operator']

export const inviteRoutes = async (app: App, { db, config }: { db: Kysely<DB>; config: OperatorConfig }) => {
  const ctx = (request: Parameters<typeof requireOperator>[0]) => ({
    db,
    config,
    operatorId: requireOperator(request).operatorId,
  })

  app.get('/invites', { schema: { tags } }, async () => service.listInvites(db))

  app.post('/invites', { schema: { tags, body: CreateBody } }, async (request, reply) =>
    reply.status(201).send(await service.createInvite(ctx(request), request.body)),
  )

  app.post('/invites/:id/resend', { schema: { tags, params: Params } }, async (request, reply) =>
    reply.status(201).send(await service.reissueInvite(ctx(request), request.params.id)),
  )

  app.post(
    '/invites/:id/email',
    { schema: { tags, params: Params, body: EmailBody } },
    async (request, reply) =>
      reply
        .status(201)
        .send(await service.reissueInvite(ctx(request), request.params.id, request.body.owner_email)),
  )

  app.post('/invites/:id/revoke', { schema: { tags, params: Params } }, async (request) =>
    service.revokeInvite(ctx(request), request.params.id),
  )
}

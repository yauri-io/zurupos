// *Buka toko* and *Minta akses* (SPEC §20.4, §20.2, D-105). The operator can
// open a shop only while its owner's grant is on, and can only ask for one.
import type { Kysely } from 'kysely'
import { generateToken } from '../../../auth/tokens.js'
import type { DB } from '../../../db/types.js'
import { apiError } from '../../../http/errors.js'
import { iso, isoOrNull } from '../../../http/serialize.js'
import { enqueueEmail } from '../../../outbox/enqueue.js'
import { renderSupportRequest } from '../../../outbox/templates/support-request.js'
import type { OperatorConfig } from '../../config.js'
import { lockShop } from '../shops/actions.js'
import { shopRows } from '../shops/queries.js'
import { stateOf } from '../shops/state.js'
import * as q from './queries.js'

type Ctx = { db: Kysely<DB>; config: OperatorConfig; operatorId: string }

export const HANDOFF_SECONDS = 60

export const supportCard = async (db: Kysely<DB>, tenantId: string) => {
  const [grants, lastRequest] = await Promise.all([
    q.grantsOf(db, tenantId),
    q.lastRequestSince(db, tenantId),
  ])
  const now = Date.now()
  const active = grants.find((g) => g.revoked_at === null && g.expires_at.getTime() > now)
  return {
    active_until: active ? iso(active.expires_at) : null,
    requested_at: isoOrNull(lastRequest),
    grants: grants.map((g) => ({ expires_at: iso(g.expires_at), revoked_at: isoOrNull(g.revoked_at) })),
  }
}

// A 60-second, single-use link into the shop's dashboard. The token goes in the
// fragment, so it never reaches a server log or a Referer.
export const openShop = async (ctx: Ctx, tenantId: string) => {
  const [shop] = await shopRows(ctx.db, { id: tenantId })
  if (!shop) throw apiError('NOT_FOUND')
  if (!(await q.activeUntil(ctx.db, tenantId))) throw apiError('CONFLICT', { reason: 'support_inactive' })
  const name = await q.operatorName(ctx.db, ctx.operatorId)
  const { token, hash } = generateToken()
  await q.insertHandoff(ctx.db, {
    token_hash: hash,
    tenant_id: tenantId,
    operator_id: ctx.operatorId,
    operator_name: name,
    seconds: HANDOFF_SECONDS,
  })
  return { url: `${ctx.config.dashboardUrl}/support/masuk#${token}` }
}

// Ask the owner for access, or for more time while it's on. Once per shop per
// 24 hours; the subscription row lock makes two requests at once send one.
export const requestAccess = (ctx: Ctx, tenantId: string) =>
  ctx.db.transaction().execute(async (trx) => {
    const shop = await lockShop(trx, tenantId)
    if (stateOf(shop).status === 'ended') throw apiError('CONFLICT', { reason: 'ended' })
    if (!shop.owner_email) throw apiError('CONFLICT', { reason: 'no_owner_email' })
    if (await q.lastRequestSince(trx, tenantId)) throw apiError('RATE_LIMITED', { reason: 'once_a_day' })
    const until = await q.activeUntil(trx, tenantId)
    const link = `${ctx.config.dashboardUrl}/settings#bantuan`
    await enqueueEmail(trx, {
      tenantId,
      kind: 'support_request',
      to: [shop.owner_email],
      email: renderSupportRequest({
        locale: shop.owner_locale === 'en' ? 'en' : 'id',
        shopName: shop.name,
        link,
        activeUntil: until,
        timezone: shop.timezone,
      }),
    })
    await trx
      .insertInto('operator_log')
      .values({
        operator_id: ctx.operatorId,
        action: 'support_requested',
        tenant_id: tenantId,
        tenant_name: shop.name,
        data: { kind: until ? 'extend' : 'grant' },
      })
      .execute()
    return { link }
  })

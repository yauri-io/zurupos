// Support access (SPEC §20.2–§20.4, D-105): the owner grants, extends and turns
// off; the operator can only ask. A support session is a dashboard session in
// the shop's own tenant context, as the shop's support user.
import { writeAudit, markSupportTx } from '../../audit/audit.js'
import type { AuthContext } from '../../auth/context.js'
import { insertSession } from '../../auth/queries.js'
import { generateToken } from '../../auth/tokens.js'
import { loadSubscription } from '../../billing/subscription.js'
import type { Tx } from '../../db/with-tenant.js'
import { apiError } from '../../http/errors.js'
import { iso } from '../../http/serialize.js'
import * as q from './queries.js'
import { EXTEND_DAYS, GRANT_DAYS, MAX_DAYS_AHEAD } from './schemas.js'

export const SUPPORT_SESSION_HOURS = 2

const isEnded = async (trx: Tx, tenantId: string) =>
  (await loadSubscription(trx, tenantId)).status === 'ended'

export const supportAccess = async (trx: Tx, tenantId: string) => {
  const [grant, sessions, ended] = await Promise.all([
    q.activeGrant(trx, tenantId),
    q.recentSessions(trx, tenantId),
    isEnded(trx, tenantId),
  ])
  return {
    grant: grant
      ? {
          id: grant.id,
          starts_at: iso(grant.starts_at),
          expires_at: iso(grant.expires_at),
          granted_by: grant.granted_by_name,
        }
      : null,
    can_grant: !ended,
    grant_days: [...GRANT_DAYS],
    extend_days: [...EXTEND_DAYS],
    sessions: sessions.map((s) => ({
      id: s.id,
      operator_name: s.support_operator_name ?? '',
      started_at: iso(s.created_at),
      ended_at: iso(s.revoked_at !== null && s.revoked_at < s.expires_at ? s.revoked_at : s.expires_at),
    })),
  }
}

// The dashboard banner (SPEC §20.5): when the shop's access ends, if it is on.
export const activeGrantEnd = async (trx: Tx, tenantId: string) =>
  (await q.activeGrant(trx, tenantId))?.expires_at ?? null

const audit = (
  trx: Tx,
  auth: AuthContext,
  action: 'support.grant' | 'support.extend' | 'support.revoke',
  grant: { id: string; starts_at: Date; expires_at: Date },
  extra: Record<string, unknown> = {},
) =>
  writeAudit(trx, {
    tenantId: auth.tenantId,
    actorUserId: auth.userId,
    action,
    entityType: 'support_grant',
    entityId: grant.id,
    data: { starts_at: iso(grant.starts_at), expires_at: iso(grant.expires_at), ...extra },
  })

// Grant: refused while one is on (extend instead) and once the shop has ended.
export const grant = async (trx: Tx, auth: AuthContext, days: number) => {
  await q.lockShopGrants(trx, auth.tenantId)
  if (await isEnded(trx, auth.tenantId)) throw apiError('SUBSCRIPTION_ENDED')
  if (await q.activeGrant(trx, auth.tenantId)) throw apiError('CONFLICT', { reason: 'support_active' })
  const row = await q.insertGrant(trx, auth.tenantId, auth.userId, days)
  await audit(trx, auth, 'support.grant', row, { days })
  return supportAccess(trx, auth.tenantId)
}

// The signup consent box (SPEC §20.7): a fresh shop has no grant and can't have
// ended, so this is a plain grant by its new owner.
export const SIGNUP_GRANT_DAYS = 7
export const grantAtSignup = async (trx: Tx, tenantId: string, ownerId: string) => {
  const row = await q.insertGrant(trx, tenantId, ownerId, SIGNUP_GRANT_DAYS)
  await writeAudit(trx, {
    tenantId,
    actorUserId: ownerId,
    action: 'support.grant',
    entityType: 'support_grant',
    entityId: row.id,
    data: {
      starts_at: iso(row.starts_at),
      expires_at: iso(row.expires_at),
      days: SIGNUP_GRANT_DAYS,
      at_signup: true,
    },
  })
}

// Extend: refused when nothing is on (grant instead); capped at 30 days ahead.
export const extend = async (trx: Tx, auth: AuthContext, days: number) => {
  await q.lockShopGrants(trx, auth.tenantId)
  if (await isEnded(trx, auth.tenantId)) throw apiError('SUBSCRIPTION_ENDED')
  const current = await q.activeGrant(trx, auth.tenantId)
  if (!current) throw apiError('CONFLICT', { reason: 'support_inactive' })
  const row = await q.extendGrant(trx, auth.tenantId, current.id, days, MAX_DAYS_AHEAD)
  await audit(trx, auth, 'support.extend', row, { days, previous_expires_at: iso(current.expires_at) })
  return supportAccess(trx, auth.tenantId)
}

// Turn off: the grant and every open support session, in one transaction.
// Nothing on is not an error: the owner's intent already holds.
export const revoke = async (trx: Tx, auth: AuthContext) => {
  await q.lockShopGrants(trx, auth.tenantId)
  const current = await q.activeGrant(trx, auth.tenantId)
  if (current) {
    const row = await q.revokeGrant(trx, auth.tenantId, current.id, auth.userId)
    await audit(trx, auth, 'support.revoke', row, { revoked_at: iso(row.revoked_at ?? new Date()) })
  }
  await q.revokeSupportSessions(trx, auth.tenantId)
  return supportAccess(trx, auth.tenantId)
}

export type Handoff = { tenantId: string; operatorId: string; operatorName: string }

// Entering a shop (§20.4 step 2), after the handoff was spent: inside the
// shop's tenant transaction, check the grant, create the support user if
// missing, open the session. Returns null when there's nothing to open.
export const openSupportSession = async (trx: Tx, handoff: Handoff): Promise<{ token: string } | null> => {
  await q.lockShopGrants(trx, handoff.tenantId)
  const current = await q.activeGrant(trx, handoff.tenantId)
  if (!current || (await isEnded(trx, handoff.tenantId))) return null
  const userId = await q.ensureSupportUser(trx, handoff.tenantId)
  const { token, hash } = generateToken()
  const session = await insertSession(trx, {
    tenant_id: handoff.tenantId,
    user_id: userId,
    kind: 'support',
    device_id: null,
    token_hash: hash,
    expires_at: await q.supportSessionEnd(trx, current.expires_at, SUPPORT_SESSION_HOURS),
    support_grant_id: current.id,
    support_operator_id: handoff.operatorId,
    support_operator_name: handoff.operatorName,
  })
  markSupportTx(trx, { operator_id: handoff.operatorId, operator_name: handoff.operatorName })
  await writeAudit(trx, {
    tenantId: handoff.tenantId,
    actorUserId: userId,
    action: 'support.session_start',
    entityType: 'session',
    entityId: session.id,
    data: { expires_at: iso(session.expires_at), grant_id: current.id },
  })
  return { token }
}

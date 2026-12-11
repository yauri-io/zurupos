// Append-only audit log (SPEC §4.1). Always written inside the business transaction.
import type { Tx } from '../db/with-tenant.js'

// Every entry written in a support session names the operator (SPEC §20.3).
// request.tenantTx marks the transaction once, so no call site can forget it.
export type SupportMark = { operator_id: string; operator_name: string }
const supportTx = new WeakMap<Tx, SupportMark>()

export const markSupportTx = (trx: Tx, mark: SupportMark) => {
  supportTx.set(trx, mark)
}

export type AuditAction =
  | 'user.create'
  | 'user.update'
  | 'user.role_change'
  | 'user.deactivate'
  | 'user.pin_reset'
  | 'user.password_reset'
  | 'user.invite_accept'
  | 'device.pair'
  | 'device.revoke'
  | 'tenant.signup'
  | 'settings.change'
  | 'menu.price_change'
  | 'recipe.change'
  | 'option_effects.change'
  | 'stock.count'
  | 'order.void'
  | 'order.custom_discount'
  | 'online_menu.publish'
  | 'online_menu.unpublish'
  | 'online_menu.slug'
  | 'menu.import'
  | 'support.grant'
  | 'support.extend'
  | 'support.revoke'
  | 'support.session_start'

export const writeAudit = (
  trx: Tx,
  entry: {
    tenantId: string
    actorUserId: string
    action: AuditAction
    entityType: string
    entityId: string | null
    data?: Record<string, unknown>
  },
) =>
  trx
    .insertInto('audit_log')
    .values({
      tenant_id: entry.tenantId,
      actor_user_id: entry.actorUserId,
      action: entry.action,
      entity_type: entry.entityType,
      entity_id: entry.entityId,
      data: JSON.stringify(
        supportTx.has(trx) ? { ...entry.data, support: supportTx.get(trx) } : (entry.data ?? {}),
      ),
    })
    .execute()

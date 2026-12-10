// Non-payment is enforced at the door, never on a sale in progress (SPEC
// §19.1 #3, §19.3): new staff PIN logins, device pairing, a manager's
// dashboard login once ended, and the report and low-stock emails.
// POST /v1/orders is never checked.
import type { Tx } from '../db/with-tenant.js'
import type { SubscriptionStatus } from '../domain/subscription-status.js'
import { apiError } from '../http/errors.js'
import { loadSubscription, type LoadedSubscription } from './subscription.js'

export const isServiceClosed = (status: SubscriptionStatus): boolean =>
  status === 'paused' || status === 'ended'

// Throws 403 SUBSCRIPTION_PAUSED / SUBSCRIPTION_ENDED; returns the subscription otherwise.
export const assertServiceOpen = async (trx: Tx, tenantId: string): Promise<LoadedSubscription> => {
  const subscription = await loadSubscription(trx, tenantId)
  if (subscription.status === 'paused') throw apiError('SUBSCRIPTION_PAUSED')
  if (subscription.status === 'ended') throw apiError('SUBSCRIPTION_ENDED')
  return subscription
}

// For emails that stop while the shop is paused or ended.
export const serviceOpen = async (trx: Tx, tenantId: string): Promise<boolean> =>
  !isServiceClosed((await loadSubscription(trx, tenantId)).status)

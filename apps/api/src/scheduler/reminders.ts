// Billing reminders (SPEC §19.7, D-103) for one shop, in its own tenant
// transaction: the run row and the outbox row commit together, so a reminder
// goes out at most once even with parallel scheduler passes.
import { loadSubscription } from '../billing/subscription.js'
import type { Tx } from '../db/with-tenant.js'
import { MONTHLY_PRICE } from '../domain/billing-price.js'
import { dueReminder } from '../domain/billing-reminders.js'
import { enqueueEmail } from '../outbox/enqueue.js'
import { renderBillingReminder } from '../outbox/templates/billing-reminder.js'
import * as q from './queries.js'

export type ReminderOutcome = 'reminder_sent' | 'reminder_already_sent' | 'reminder_none'

export const sendReminder = async (
  trx: Tx,
  tenantId: string,
  dashboardUrl: string,
): Promise<ReminderOutcome> => {
  const s = await loadSubscription(trx, tenantId)
  const due = dueReminder(s)
  if (
    !due ||
    s.coverage_end === null ||
    s.pause_from === null ||
    s.ends_from === null ||
    s.delete_after === null
  ) {
    return 'reminder_none'
  }
  const shop = await q.shopAndOwner(trx, tenantId)
  // Owner only: it is about money (SPEC §19.7).
  if (!shop.ownerEmail) return 'reminder_none'
  if (!(await q.claimReminder(trx, tenantId, due.kind, due.anchor))) return 'reminder_already_sent'
  await enqueueEmail(trx, {
    tenantId,
    kind: 'billing_reminder',
    to: [shop.ownerEmail],
    email: renderBillingReminder({
      locale: shop.locale,
      kind: due.kind,
      shopName: shop.name,
      today: s.today,
      coverageEnd: s.coverage_end,
      pauseFrom: s.pause_from,
      endsFrom: s.ends_from,
      deleteAfter: s.delete_after,
      referenceCode: s.reference_code,
      monthlyPrice: MONTHLY_PRICE,
      link: `${dashboardUrl}/billing`,
    }),
  })
  return 'reminder_sent'
}

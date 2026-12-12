// Outbox (SPEC §10). The email is rendered by the caller and inserted inside the
// caller's tenant transaction, so it is atomic with the business change.
// zuru_app has INSERT only on outbox; the worker (M3) sends it.
import type { Kysely, Transaction } from 'kysely'
import type { DB } from '../db/types.js'
import type { RenderedEmail } from './templates/types.js'

export type EmailKind =
  | 'low_stock'
  | 'password_reset'
  | 'manager_invite'
  | 'daily_summary'
  | 'weekly_summary'
  | 'billing_reminder'
  // From the operator console (B3): to an owner, and the operator's digests.
  | 'billing_notice'
  | 'operator_digest'
  // The operator asks the owner for support access (S1, SPEC §20.2).
  | 'support_request'
  // A pre-filled invite to a shop's owner-to-be (S3, SPEC §20.7); no tenant yet.
  | 'signup_invite'

// A digest to the operator and an invite belong to no shop (tenantId null); every other
// email does (a check on outbox enforces it).
export const enqueueEmail = (
  trx: Transaction<DB> | Kysely<DB>,
  input: { tenantId: string | null; kind: EmailKind; to: string[]; email: RenderedEmail },
) =>
  trx
    .insertInto('outbox')
    .values({
      tenant_id: input.tenantId,
      kind: input.kind,
      to_addresses: [...new Set(input.to.map((a) => a.toLowerCase()))],
      subject: input.email.subject,
      html: input.email.html,
      text: input.email.text,
    })
    .execute()

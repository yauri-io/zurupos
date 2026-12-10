// Operator digests (SPEC §19.8): daily at 08:00 Asia/Jakarta when there is
// anything to act on, weekly on Monday with the Ringkasan numbers. Each period
// is claimed in operator_digest_runs with the outbox row, so two passes or two
// processes never send twice. A day the job missed entirely isn't caught up.
import { sql, type Kysely } from 'kysely'
import type { DB } from '../../db/types.js'
import { enqueueEmail } from '../../outbox/enqueue.js'
import { digestHasWork, renderOperatorDigest } from '../../outbox/templates/operator-digest.js'
import { summary } from '../modules/summary/service.js'

export const DIGEST_HOUR = 8

// Jakarta's local date, hour and weekday (1 = Monday) at `now`.
export const jakarta = (now: Date) => {
  const local = new Date(now.getTime() + 7 * 3_600_000)
  return {
    date: local.toISOString().slice(0, 10),
    hour: local.getUTCHours(),
    weekday: local.getUTCDay() || 7,
  }
}

export const dueDigests = (now: Date): ('daily' | 'weekly')[] => {
  const j = jakarta(now)
  if (j.hour < DIGEST_HOUR) return []
  return j.weekday === 1 ? ['daily', 'weekly'] : ['daily']
}

export const runDigests = async (
  db: Kysely<DB>,
  opts: { now: Date; to: string | null; link: string },
): Promise<{ sent: number; quiet: number; already: number }> => {
  const result = { sent: 0, quiet: 0, already: 0 }
  if (!opts.to) return result
  const to = opts.to
  const day = jakarta(opts.now).date
  for (const kind of dueDigests(opts.now)) {
    await db.transaction().execute(async (trx) => {
      const claimed = await sql`
        insert into operator_digest_runs (kind, period_start) values (${kind}, ${day}::date)
        on conflict (kind, period_start) do nothing returning id`.execute(trx)
      if (claimed.rows.length === 0) {
        result.already++
        return
      }
      const s = await summary(db)
      const input = {
        kind,
        day,
        link: opts.link,
        counts: s.counts,
        paidThisMonth: s.paid_this_month,
        claimsWaiting: s.claims_waiting,
        pausingTomorrow: s.pausing_tomorrow.map((x) => x.name),
        dueForDeletion: s.due_for_deletion.map((x) => x.name),
        goneQuiet: s.gone_quiet.map((x) => x.name),
      }
      if (kind === 'daily' && !digestHasWork(input)) {
        result.quiet++
        return
      }
      await enqueueEmail(trx, {
        tenantId: null,
        kind: 'operator_digest',
        to: [to],
        email: renderOperatorDigest(input),
      })
      result.sent++
    })
  }
  return result
}

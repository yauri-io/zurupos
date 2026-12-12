// Undangan (SPEC §19.6, §19.8) and *Daftarkan toko* (§20.7): single-use signup
// links. Only the token's SHA-256 is stored; the link is shown once. A
// pre-filled invite carries the shop and its owner, and is emailed to the owner
// from the operator process. Resending or changing the email issues a new link
// and revokes the old one.
import type { Kysely, Selectable, Transaction } from 'kysely'
import { generateToken } from '../../../auth/tokens.js'
import type { DB, SignupInvites } from '../../../db/types.js'
import { apiError } from '../../../http/errors.js'
import { iso, isoOrNull } from '../../../http/serialize.js'
import { enqueueEmail } from '../../../outbox/enqueue.js'
import { renderSignupInvite } from '../../../outbox/templates/signup-invite.js'
import type { OperatorConfig } from '../../config.js'
import * as q from './queries.js'

type Ctx = { db: Kysely<DB>; config: OperatorConfig; operatorId: string }

export const INVITE_TTL_MS = 7 * 86_400_000
export const DEFAULT_TRIAL_DAYS = 14

export type CreateInput = {
  trial_days?: number
  note?: string
  shop_name?: string
  owner_name?: string
  owner_email?: string
  owner_phone?: string
  promoter_name?: string
}

type Prefill = {
  shop_name: string
  owner_name: string
  owner_email: string
  owner_phone: string | null
}

const blankToNull = (v: string | undefined) => {
  const t = v?.trim() ?? ''
  return t === '' ? null : t
}

const invalid = (field: string, problem: string) => apiError('VALIDATION', { field, problem })

// "0812-3456 7890" and "+62 (812) 3456.7890" both become digits, a leading +
// kept. Anything else is refused rather than guessed at.
export const normalisePhone = (raw: string | undefined): string | null => {
  const v = blankToNull(raw)
  if (v === null) return null
  const compact = v.replace(/[\s\-.()]/g, '')
  if (!/^\+?[0-9]{6,20}$/.test(compact)) throw invalid('owner_phone', 'invalid')
  return compact
}

// Shop name, owner name and email go together; the phone needs them.
const prefillOf = (input: CreateInput): Prefill | null => {
  const shop = blankToNull(input.shop_name)
  const owner = blankToNull(input.owner_name)
  const email = blankToNull(input.owner_email)
  const phone = normalisePhone(input.owner_phone)
  if (shop === null && owner === null && email === null && phone === null) return null
  if (shop === null) throw invalid('shop_name', 'required')
  if (owner === null) throw invalid('owner_name', 'required')
  if (email === null) throw invalid('owner_email', 'required')
  return { shop_name: shop, owner_name: owner, owner_email: email.toLowerCase(), owner_phone: phone }
}

const linkFor = (config: OperatorConfig, token: string) => `${config.dashboardUrl}/signup?undangan=${token}`

const sendEmail = (trx: Transaction<DB>, link: string, invite: Prefill, trialDays: number, expiresAt: Date) =>
  enqueueEmail(trx, {
    tenantId: null,
    kind: 'signup_invite',
    to: [invite.owner_email],
    email: renderSignupInvite({
      ownerName: invite.owner_name,
      shopName: invite.shop_name,
      trialDays,
      link,
      expiresAt,
    }),
  })

export const createInvite = async (ctx: Ctx, input: CreateInput) => {
  const prefill = prefillOf(input)
  const promoter = blankToNull(input.promoter_name)
  const trialDays = input.trial_days ?? DEFAULT_TRIAL_DAYS
  const { token, hash } = generateToken()
  const link = linkFor(ctx.config, token)
  const invite = await ctx.db.transaction().execute(async (trx) => {
    const row = await q.insertInvite(trx, {
      token_hash: hash,
      trial_days: trialDays,
      expires_at: new Date(Date.now() + INVITE_TTL_MS),
      created_by_operator_id: ctx.operatorId,
      promoter_name: promoter,
      ...(prefill ?? {}),
    })
    // Free-text notes about an invite go here, not on the invite (§19.4).
    await q.logAction(trx, ctx.operatorId, 'invite_created', {
      invite_id: row.id,
      trial_days: trialDays,
      note: blankToNull(input.note),
      prefilled: prefill !== null,
    })
    if (prefill) await sendEmail(trx, link, prefill, trialDays, row.expires_at)
    return row
  })
  return {
    id: invite.id,
    trial_days: trialDays,
    expires_at: iso(invite.expires_at),
    link,
    emailed_to: prefill?.owner_email ?? null,
  }
}

// *Kirim ulang* and *Ubah email*: only for a pre-filled invite nobody used or
// cancelled (an expired one may be sent again). The new invite copies the old
// one, with a new token and seven more days, and the old one is revoked in the
// same transaction.
export const reissueInvite = (ctx: Ctx, id: string, ownerEmail?: string) =>
  ctx.db.transaction().execute(async (trx) => {
    const old = await q.lockInvite(trx, id)
    if (!old) throw apiError('NOT_FOUND')
    if (old.used_at !== null || old.revoked_at !== null)
      throw apiError('CONFLICT', { reason: 'invite_closed' })
    const prefill = prefillOfRow(old)
    if (!prefill) throw apiError('CONFLICT', { reason: 'not_prefilled' })
    const email = ownerEmail?.trim().toLowerCase() ?? prefill.owner_email
    const next = { ...prefill, owner_email: email }
    await q.revokeInvite(trx, old.id)
    const { token, hash } = generateToken()
    const row = await q.insertInvite(trx, {
      token_hash: hash,
      trial_days: old.trial_days,
      promoter_id: old.promoter_id,
      promoter_name: old.promoter_name,
      expires_at: new Date(Date.now() + INVITE_TTL_MS),
      created_by_operator_id: ctx.operatorId,
      ...next,
    })
    await q.logAction(trx, ctx.operatorId, 'invite_reissued', {
      invite_id: row.id,
      replaces: old.id,
      email_changed: email !== prefill.owner_email,
    })
    const link = linkFor(ctx.config, token)
    await sendEmail(trx, link, next, old.trial_days, row.expires_at)
    return {
      id: row.id,
      trial_days: old.trial_days,
      expires_at: iso(row.expires_at),
      link,
      emailed_to: email,
    }
  })

const prefillOfRow = (r: Selectable<SignupInvites>): Prefill | null =>
  r.shop_name !== null && r.owner_name !== null && r.owner_email !== null
    ? {
        shop_name: r.shop_name,
        owner_name: r.owner_name,
        owner_email: r.owner_email,
        owner_phone: r.owner_phone,
      }
    : null

export const revokeInvite = async (ctx: Ctx, id: string) => {
  const res = await q.revokeInvite(ctx.db, id)
  if (res.numUpdatedRows === 0n) throw apiError('CONFLICT', { reason: 'invite_closed' })
  await q.logAction(ctx.db, ctx.operatorId, 'invite_revoked', { invite_id: id })
  return { ok: true }
}

export const listInvites = async (db: Kysely<DB>) => {
  const rows = await q.listInvites(db)
  return {
    invites: rows.map((r) => ({
      id: r.id,
      trial_days: r.trial_days,
      expires_at: iso(r.expires_at),
      used_at: isoOrNull(r.used_at),
      revoked_at: isoOrNull(r.revoked_at),
      created_at: iso(r.created_at),
      used_by: r.used_by,
      shop_name: r.shop_name,
      owner_name: r.owner_name,
      owner_email: r.owner_email,
      owner_phone: r.owner_phone,
      promoter_name: r.promoter_name,
    })),
  }
}

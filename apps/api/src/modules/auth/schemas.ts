import { Type } from 'typebox'
import { SubscriptionSummary } from '../billing/schemas.js'
import { AnyRole, Body, DateTime, Email, Locale, Nullable, Password, Pin, Uuid } from '../../http/schemas.js'

const InviteToken = Type.String({ pattern: '^[A-Za-z0-9_-]{43}$' })

export const SignupBody = Body({
  shop_name: Type.String({ minLength: 1, maxLength: 120 }),
  name: Type.String({ minLength: 1, maxLength: 80 }),
  email: Email,
  password: Password,
  pin: Pin,
  locale: Type.Optional(Locale),
  // A single-use invite from the operator console (SPEC §19.6): signup works with
  // one even while SIGNUP_ENABLED=false.
  invite: Type.Optional(InviteToken),
  // *Izinkan tim Zuru membantu menyiapkan toko selama 7 hari* (SPEC §20.7).
  support_consent: Type.Optional(Type.Boolean()),
})

// The signup page reads a pre-filled invite's fields (SPEC §20.7).
export const InviteBody = Body({ invite: InviteToken })
export const InviteResponse = Type.Object({
  trial_days: Type.Integer(),
  shop_name: Nullable(Type.String()),
  owner_name: Nullable(Type.String()),
  owner_email: Nullable(Type.String()),
})

export const LoginBody = Body({
  email: Email,
  password: Password,
  // Required when the API has a Turnstile secret key (D-064). Cloudflare caps tokens at 2048 chars.
  turnstile_token: Type.Optional(Type.String({ minLength: 1, maxLength: 2048 })),
})

export const ForgotBody = Body({ email: Email })

// A support handoff token (SPEC §20.4); any other shape gets the same error.
export const SupportEntryBody = Body({ token: Type.String({ minLength: 1, maxLength: 100 }) })

export const TokenPasswordBody = Body({
  token: Type.String({ minLength: 1, maxLength: 100 }),
  password: Password,
})

export const MeResponse = Type.Object({
  user: Type.Object({
    id: Uuid,
    name: Type.String(),
    role: AnyRole,
    email: Type.Union([Type.String(), Type.Null()]),
    locale: Locale,
  }),
  // The dashboard computes "today" as a business date (SPEC §12.1) from these two.
  tenant: Type.Object({
    id: Uuid,
    name: Type.String(),
    timezone: Type.String(),
    business_day_cutoff_hour: Type.Integer(),
  }),
  session: Type.Object({
    kind: Type.Union([Type.Literal('dashboard'), Type.Literal('staff'), Type.Literal('support')]),
    device_id: Type.Union([Uuid, Type.Null()]),
    // A support session (SPEC §20.4): the bar's operator name and end time.
    support: Type.Union([Type.Object({ operator_name: Type.String(), expires_at: DateTime }), Type.Null()]),
  }),
  // SPEC §20.5: the banner while the shop's support access is on.
  support_access: Type.Union([Type.Object({ expires_at: DateTime }), Type.Null()]),
  permissions: Type.Array(Type.String()),
  // SPEC §19.3: banners and the route guard.
  subscription: SubscriptionSummary,
})

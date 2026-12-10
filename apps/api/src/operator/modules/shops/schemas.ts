import { Type } from 'typebox'
import { Nullable } from '../../../http/schemas.js'

const DateOnly = Type.String({ format: 'date' })
const Reason = Type.String({ minLength: 1, maxLength: 300 })
const Note = Type.String({ minLength: 1, maxLength: 2000 })
const obj = <T extends Parameters<typeof Type.Object>[0]>(p: T) =>
  Type.Object(p, { additionalProperties: false })

export const ShopParams = obj({ id: Type.String({ format: 'uuid' }) })
export const ShopQuery = obj({
  status: Type.Optional(Type.Enum(['trial', 'active', 'free', 'past_due', 'paused', 'ended'])),
  q: Type.Optional(Type.String({ maxLength: 100 })),
})

export const AddDaysBody = obj({
  days: Type.Integer({ minimum: 1, maximum: 366 }),
  reason_public: Reason,
  note_internal: Type.Optional(Note),
})
export const RecordPaymentBody = obj({
  months: Type.Union([Type.Literal(1), Type.Literal(12)]),
  amount: Type.Integer({ minimum: 1, maximum: 100_000_000 }),
  paid_on: DateOnly,
  bank_reference: Type.Optional(Nullable(Type.String({ minLength: 1, maxLength: 100 }))),
  claim_id: Type.Optional(Nullable(Type.String({ format: 'uuid' }))),
  note_internal: Type.Optional(Note),
})
export const ReasonBody = obj({ reason_public: Reason, note_internal: Type.Optional(Note) })
export const OptionalReasonBody = obj({
  reason_public: Type.Optional(Reason),
  note_internal: Type.Optional(Note),
})
export const CorrectDatesBody = obj({
  trial_ends_at: DateOnly,
  paid_until: Nullable(DateOnly),
  reason_public: Reason,
  note_internal: Type.Optional(Note),
})
export const EndBody = obj({
  confirm_name: Type.String({ minLength: 1, maxLength: 120 }),
  reason_public: Type.Optional(Reason),
  note_internal: Type.Optional(Note),
})
export const FreeBody = obj({
  free_until: Nullable(DateOnly),
  reason_public: Reason,
  note_internal: Type.Optional(Note),
})
export const YearlyBody = obj({ offered: Type.Boolean() })
export const ObjEmpty = obj({})

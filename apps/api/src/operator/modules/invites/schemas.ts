import { Type } from 'typebox'
import { Email } from '../../../http/schemas.js'

// Trial length: 14 by default, up to 90 for the pilot (SPEC §20.7).
export const MAX_TRIAL_DAYS = 90

const Text = (max: number) => Type.String({ minLength: 1, maxLength: max })

// A plain invite (§19.6) or, with the shop and owner, a pre-filled one (§20.7).
// Shop name, owner name and email go together; checked in the service.
export const CreateBody = Type.Object(
  {
    trial_days: Type.Optional(Type.Integer({ minimum: 1, maximum: MAX_TRIAL_DAYS })),
    note: Type.Optional(Type.String({ maxLength: 300 })),
    shop_name: Type.Optional(Text(120)),
    owner_name: Type.Optional(Text(80)),
    owner_email: Type.Optional(Email),
    // A WhatsApp number as typed: spaces, dashes, dots and brackets are dropped.
    owner_phone: Type.Optional(Type.String({ maxLength: 40 })),
    promoter_name: Type.Optional(Type.String({ maxLength: 80 })),
  },
  { additionalProperties: false },
)

export const Params = Type.Object({ id: Type.String({ format: 'uuid' }) }, { additionalProperties: false })

export const EmailBody = Type.Object({ owner_email: Email }, { additionalProperties: false })

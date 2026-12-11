import { Type } from 'typebox'
import { Body, DateTime, Uuid } from '../../http/schemas.js'

// SPEC §20.2: grant 1, 3, 7, 14 or 30 days; extend by 3, 7, 14 or 30.
export const GRANT_DAYS = [1, 3, 7, 14, 30] as const
export const EXTEND_DAYS = [3, 7, 14, 30] as const
export const MAX_DAYS_AHEAD = 30

const OneOf = (values: readonly number[]) => Type.Union(values.map((v) => Type.Literal(v)))

export const GrantBody = Body({ days: OneOf(GRANT_DAYS) })
export const ExtendBody = Body({ days: OneOf(EXTEND_DAYS) })

export const SupportAccessResponse = Type.Object({
  grant: Type.Union([
    Type.Object({
      id: Uuid,
      starts_at: DateTime,
      expires_at: DateTime,
      granted_by: Type.String(),
    }),
    Type.Null(),
  ]),
  // Any billing status but ended (§20.2, D-103).
  can_grant: Type.Boolean(),
  grant_days: Type.Array(Type.Integer()),
  extend_days: Type.Array(Type.Integer()),
  sessions: Type.Array(
    Type.Object({
      id: Uuid,
      operator_name: Type.String(),
      started_at: DateTime,
      ended_at: DateTime,
    }),
  ),
})

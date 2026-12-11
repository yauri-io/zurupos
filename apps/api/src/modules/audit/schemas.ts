import { Type } from 'typebox'
import { AnyRole, DateTime, PageQuery, Uuid } from '../../http/schemas.js'

export const AuditQuery = PageQuery

export const AuditResponse = Type.Object({
  entries: Type.Array(
    Type.Object({
      id: Uuid,
      action: Type.String(),
      entity_type: Type.String(),
      entity_id: Type.Union([Uuid, Type.Null()]),
      // What changed, as the action wrote it (prices, dates, names).
      data: Type.Record(Type.String(), Type.Unknown()),
      actor: Type.Object({ id: Uuid, name: Type.String(), role: AnyRole }),
      // Set when Zuru support made the change (SPEC §20.3): shown as *Zuru Support (name)*.
      support_operator: Type.Union([Type.String(), Type.Null()]),
      created_at: DateTime,
    }),
  ),
  next_cursor: Type.Union([Type.String(), Type.Null()]),
})

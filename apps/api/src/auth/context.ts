import type { Tx } from '../db/with-tenant.js'
import type { Permission, Role } from './permissions.js'

// none: public. device: a paired device token only (staff picker, PIN login).
// dashboard: owner/manager cookie session, or Zuru support's (SPEC §20.3).
// user: dashboard session OR device + staff session.
export type AuthMode = 'none' | 'device' | 'dashboard' | 'user'

export type DeviceContext = { deviceId: string; tenantId: string }

export type SessionKind = 'dashboard' | 'staff' | 'support'

// Zuru support in a shop the owner opened (SPEC §20.3): the grant behind the
// session and the operator working in it.
export type SupportContext = {
  grantId: string
  operatorId: string
  operatorName: string
  expiresAt: Date
}

export type AuthContext = {
  tenantId: string
  userId: string
  role: Role
  name: string
  locale: 'id' | 'en'
  sessionId: string
  kind: SessionKind
  deviceId: string | null
  support: SupportContext | null
}

declare module 'fastify' {
  interface FastifyContextConfig {
    // Routes without `auth` are treated as 'user' (deny by default).
    auth?: AuthMode
    // One permission, or a list meaning "any of these" (the service then decides
    // what each one allows, e.g. void directly vs. void with approval).
    permission?: Permission | readonly Permission[]
    // Only for auth 'none' routes a browser calls without cookies and without
    // custom headers (the online menu view beacon, D-092). Default true.
    csrf?: boolean
  }
  interface FastifyRequest {
    auth: AuthContext | null
    device: DeviceContext | null
    tenantTx: <T>(fn: (trx: Tx) => Promise<T>) => Promise<T>
  }
}

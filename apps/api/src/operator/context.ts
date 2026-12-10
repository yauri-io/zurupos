// The signed-in operator on a request (SPEC §19.8).
import type { FastifyRequest } from 'fastify'
import { apiError } from '../http/errors.js'

export type OperatorContext = { operatorId: string; email: string; sessionId: string }

declare module 'fastify' {
  interface FastifyRequest {
    operator: OperatorContext | null
  }
  interface FastifyContextConfig {
    // Routes are for a signed-in operator unless they say `public`.
    opAuth?: 'public' | 'operator'
  }
}

export const requireOperator = (request: FastifyRequest): OperatorContext => {
  if (!request.operator) throw apiError('UNAUTHENTICATED')
  return request.operator
}

// The *Saya sudah transfer* form (SPEC §19.7): one multipart request with the
// fields and an optional photo of the transfer receipt (part `proof`). Parsed
// by hand because the body is multipart; every field is checked here.
import type { FastifyRequest } from 'fastify'
import type {} from '@fastify/multipart'
import type { ClaimMonths } from '../../domain/billing-price.js'
import { apiError, isApiError } from '../../http/errors.js'
import { MAX_UPLOAD_BYTES } from '../../media/pipeline.js'

// A few spare fields, so an unexpected one gets a clear error rather than a cut-off body.
export const CLAIM_LIMITS = { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 8, parts: 9 } as const

export type ClaimForm = {
  months: ClaimMonths
  transferredOn: string
  senderName: string
  senderBank: string
  proof: Buffer | null
}

const invalid = (field: string, problem: string) => apiError('VALIDATION', { field, problem })

const isRealDate = (value: string) => {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)) return false
  const d = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value
}

const text = (fields: Map<string, string>, name: string, max: number) => {
  const value = (fields.get(name) ?? '').trim()
  if (value.length < 1 || value.length > max) throw invalid(name, 'length')
  return value
}

export const readClaimForm = async (request: FastifyRequest): Promise<ClaimForm> => {
  const fields = new Map<string, string>()
  let proof: Buffer | null = null
  try {
    if (!request.isMultipart()) throw invalid('body', 'not_multipart')
    for await (const part of request.parts({ limits: CLAIM_LIMITS })) {
      if (part.type === 'file') {
        if (part.fieldname !== 'proof' || proof !== null) throw invalid(part.fieldname, 'unexpected_file')
        proof = await part.toBuffer()
      } else {
        const known = ['months', 'transferred_on', 'sender_name', 'sender_bank']
        if (!known.includes(part.fieldname) || fields.has(part.fieldname) || typeof part.value !== 'string') {
          throw invalid(part.fieldname, 'unexpected_field')
        }
        fields.set(part.fieldname, part.value)
      }
    }
  } catch (err) {
    if (isApiError(err)) throw err
    if ((err as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE') {
      throw apiError('FILE_TOO_LARGE', { max_bytes: MAX_UPLOAD_BYTES })
    }
    throw invalid('body', 'bad_upload')
  }
  const months = fields.get('months')
  if (months !== '1' && months !== '12') throw invalid('months', 'one_or_twelve')
  const transferredOn = fields.get('transferred_on') ?? ''
  if (!isRealDate(transferredOn)) throw invalid('transferred_on', 'not_a_date')
  return {
    months: months === '12' ? 12 : 1,
    transferredOn,
    senderName: text(fields, 'sender_name', 120),
    senderBank: text(fields, 'sender_bank', 60),
    proof: proof !== null && proof.length > 0 ? proof : null,
  }
}

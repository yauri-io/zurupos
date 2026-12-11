// The uploaded workbook: one multipart part `file`, at most 2 MB (SPEC §20.6).
import type { FastifyRequest } from 'fastify'
import type {} from '@fastify/multipart'
import { apiError, isApiError } from '../../http/errors.js'
import { MAX_UPLOAD_BYTES } from '../../media/pipeline.js'
import type { ImportFile } from './service.js'

export const IMPORT_LIMITS = { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 2, parts: 3 } as const

const invalid = (field: string, problem: string) => apiError('VALIDATION', { field, problem })

export const readImportFile = async (request: FastifyRequest): Promise<ImportFile> => {
  let file: ImportFile | null = null
  try {
    if (!request.isMultipart()) throw invalid('body', 'not_multipart')
    for await (const part of request.parts({ limits: IMPORT_LIMITS })) {
      if (part.type !== 'file' || part.fieldname !== 'file' || file !== null) {
        throw invalid(part.fieldname, 'unexpected_field')
      }
      const data = await part.toBuffer()
      const name = (part.filename || 'menu.xlsx').slice(0, 200)
      file = { name, data }
    }
  } catch (err) {
    if (isApiError(err)) throw err
    if ((err as { code?: string }).code === 'FST_REQ_FILE_TOO_LARGE') {
      throw apiError('FILE_TOO_LARGE', { max_bytes: MAX_UPLOAD_BYTES })
    }
    throw invalid('body', 'bad_upload')
  }
  if (!file || file.data.length === 0) throw invalid('file', 'required')
  if (!/\.xlsx$/i.test(file.name)) throw invalid('file', 'not_xlsx')
  return file
}

// The owner's subscription page and claims (SPEC §19.7). Owner only.
import { randomBytes } from 'node:crypto'
import multipart from '@fastify/multipart'
import { requireAuth } from '../../http/require-auth.js'
import type { App } from '../../http/types.js'
import { processImageAt } from '../../media/pipeline.js'
import { privateKey, type PrivateStore } from '../../media/private-store.js'
import type { BillingConfig } from '../../config/env.js'
import { CLAIM_LIMITS, readClaimForm } from './read-claim.js'
import { BillingPage, CLAIM_CONSUMES } from './schemas.js'
import * as service from './service.js'

const tags = ['billing']
// One WebP, long side 1600 px: enough to read a transfer receipt.
const PROOF_SIZE = 1600

export const billingRoutes = async (
  app: App,
  { privateMedia, billing }: { privateMedia: PrivateStore; billing: BillingConfig },
) => {
  const deps: service.BillingDeps = { billing }
  await app.register(multipart, { limits: CLAIM_LIMITS })

  app.get(
    '/billing',
    {
      config: { auth: 'user', permission: 'billing.view' },
      schema: { tags, response: { 200: BillingPage } },
    },
    async (request) => request.tenantTx((trx) => service.billingPage(trx, requireAuth(request.auth), deps)),
  )

  // Order of work as for menu photos (§12.7): check the fields, re-encode and
  // store the photo (private store only), then the transaction; if it fails,
  // the stored photo is deleted again.
  app.post(
    '/billing/claims',
    {
      config: { auth: 'user', permission: 'billing.claim' },
      schema: { tags, consumes: CLAIM_CONSUMES, response: { 201: BillingPage } },
    },
    async (request, reply) => {
      const auth = requireAuth(request.auth)
      const { proof, ...form } = await readClaimForm(request)
      let storageKey: string | null = null
      if (proof) {
        const image = await processImageAt(proof, [PROOF_SIZE])
        const variant = image.variants[0]
        if (!variant) throw new Error('claim proof: no variant')
        storageKey = randomBytes(16).toString('hex')
        await privateMedia.put(privateKey(storageKey), variant.data)
      }
      let page: Awaited<ReturnType<typeof service.createClaim>>
      try {
        page = await request.tenantTx((trx) => service.createClaim(trx, auth, deps, form, storageKey))
      } catch (err) {
        if (storageKey !== null) {
          const key = privateKey(storageKey)
          await privateMedia.delete(key).catch((e: unknown) => {
            request.log.warn({ key, err: e }, 'billing: orphan proof left behind')
          })
        }
        throw err
      }
      return reply.status(201).send(page)
    },
  )
}

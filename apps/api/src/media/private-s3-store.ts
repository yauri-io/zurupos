// MEDIA_PRIVATE_DRIVER=s3: a private R2 bucket with no public access or custom
// domain (DEPLOY.md). Objects are only ever read back through the API.
import { AwsClient } from 'aws4fetch'
import { assertPrivateKey, PRIVATE_CONTENT_TYPE, type PrivateStore } from './private-store.js'

export type PrivateS3Options = {
  endpoint: string
  bucket: string
  accessKeyId: string
  secretAccessKey: string
  region?: string
  fetch?: typeof fetch
}

export const createPrivateS3Store = (opts: PrivateS3Options): PrivateStore => {
  const client = new AwsClient({
    accessKeyId: opts.accessKeyId,
    secretAccessKey: opts.secretAccessKey,
    service: 's3',
    region: opts.region ?? 'auto',
  })
  const objectUrl = (key: string) => {
    assertPrivateKey(key)
    return `${opts.endpoint}/${encodeURIComponent(opts.bucket)}/${key}`
  }
  const send = async (url: string, init: RequestInit) => (opts.fetch ?? fetch)(await client.sign(url, init))

  return {
    put: async (key, body) => {
      const res = await send(objectUrl(key), {
        method: 'PUT',
        body: new Uint8Array(body),
        headers: { 'content-type': PRIVATE_CONTENT_TYPE, 'cache-control': 'private, no-store' },
      })
      if (!res.ok) throw new Error(`private store: PUT failed with HTTP ${res.status}`)
    },
    get: async (key) => {
      const res = await send(objectUrl(key), { method: 'GET' })
      if (res.status === 404) return null
      if (!res.ok) throw new Error(`private store: GET failed with HTTP ${res.status}`)
      return Buffer.from(await res.arrayBuffer())
    },
    delete: async (key) => {
      const res = await send(objectUrl(key), { method: 'DELETE' })
      if (!res.ok && res.status !== 404)
        throw new Error(`private store: DELETE failed with HTTP ${res.status}`)
    },
  }
}

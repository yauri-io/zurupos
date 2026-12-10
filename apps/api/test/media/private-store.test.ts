// The private store for transfer receipt photos (SPEC §19.7): its own keys, no
// public URL, and config that refuses to share the public media folder or bucket.
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { loadMedia, loadPrivateMedia } from '../../src/config/env.js'
import { createPrivateLocalStore } from '../../src/media/private-local-store.js'
import { createPrivateS3Store } from '../../src/media/private-s3-store.js'
import { privateKey } from '../../src/media/private-store.js'
import { createLocalStore } from '../../src/media/local-store.js'
import { objectKey } from '../../src/media/store.js'

const KEY = privateKey('0123456789abcdef0123456789abcdef')

describe('keys', () => {
  it('private keys live under p/ and the public store refuses them', async () => {
    expect(KEY).toBe('p/0123456789abcdef0123456789abcdef.webp')
    const pub = createLocalStore({ dir: tmpdir(), publicBaseUrl: 'http://x/media' })
    expect(() => pub.url(KEY)).toThrow()
    await expect(pub.put(KEY, Buffer.from('x'))).rejects.toThrow()
    const priv = createPrivateLocalStore(tmpdir())
    await expect(
      priv.put(objectKey('0123456789abcdef0123456789abcdef', 480), Buffer.from('x')),
    ).rejects.toThrow()
    await expect(priv.get('p/../../etc/passwd')).rejects.toThrow()
  })
})

describe('local driver', () => {
  let dir = ''
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'zuru-private-'))
  })
  afterAll(() => rm(dir, { recursive: true, force: true }))

  it('puts, gets and deletes; a missing object is null', async () => {
    const store = createPrivateLocalStore(dir)
    expect(await store.get(KEY)).toBeNull()
    await store.put(KEY, Buffer.from('webp-bytes'))
    expect((await store.get(KEY))?.toString()).toBe('webp-bytes')
    await store.delete(KEY)
    expect(await store.get(KEY)).toBeNull()
    await store.delete(KEY)
  })
})

describe('s3 driver', () => {
  let server: Server
  let endpoint = ''
  const seen: { method: string; url: string; headers: Record<string, unknown> }[] = []
  let status = 200
  beforeAll(async () => {
    server = createServer((req, res) => {
      req.resume()
      req.on('end', () => {
        seen.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers })
        res.statusCode = status
        res.end(req.method === 'GET' && status === 200 ? 'webp-bytes' : '')
      })
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  afterAll(
    () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          resolve()
        })
      }),
  )
  const store = () =>
    createPrivateS3Store({ endpoint, bucket: 'zurupos-private', accessKeyId: 'k', secretAccessKey: 's3cret' })

  it('PUTs a signed, private, uncacheable object and GETs it back', async () => {
    seen.length = 0
    status = 200
    await store().put(KEY, Buffer.from('webp-bytes'))
    expect(seen[0]).toMatchObject({ method: 'PUT', url: `/zurupos-private/${KEY}` })
    expect(seen[0]?.headers['cache-control']).toBe('private, no-store')
    expect(String(seen[0]?.headers['authorization'])).toMatch(/^AWS4-HMAC-SHA256 /)
    expect((await store().get(KEY))?.toString()).toBe('webp-bytes')
    status = 404
    expect(await store().get(KEY)).toBeNull()
    await store().delete(KEY)
    status = 500
    await expect(store().get(KEY)).rejects.toThrow(/HTTP 500/)
  })
})

describe('private media config', () => {
  const publicLocal = loadMedia({
    MEDIA_PUBLIC_BASE_URL: 'http://localhost:4000/media',
    MEDIA_LOCAL_DIR: './var/media',
  })

  it('local needs its own folder, outside the served one', () => {
    expect(() => loadPrivateMedia({}, publicLocal)).toThrow(/MEDIA_PRIVATE_LOCAL_DIR/)
    expect(loadPrivateMedia({ MEDIA_PRIVATE_LOCAL_DIR: './var/private-media' }, publicLocal)).toMatchObject({
      driver: 'local',
      localDir: './var/private-media',
    })
    for (const dir of ['./var/media', './var/media/private', 'var/media/../media', './var']) {
      expect(() => loadPrivateMedia({ MEDIA_PRIVATE_LOCAL_DIR: dir }, publicLocal), dir).toThrow(/outside/)
    }
  })

  it('s3 needs every variable and refuses the public bucket', () => {
    const vars = {
      MEDIA_PRIVATE_DRIVER: 's3',
      MEDIA_PRIVATE_S3_ENDPOINT: 'https://acc.r2.cloudflarestorage.com',
      MEDIA_PRIVATE_S3_BUCKET: 'zurupos-private',
      MEDIA_PRIVATE_S3_ACCESS_KEY_ID: 'k',
      MEDIA_PRIVATE_S3_SECRET_ACCESS_KEY: 's',
    }
    expect(loadPrivateMedia(vars, publicLocal).s3).toMatchObject({ bucket: 'zurupos-private' })
    for (const key of Object.keys(vars).filter((k) => k !== 'MEDIA_PRIVATE_DRIVER')) {
      expect(() => loadPrivateMedia({ ...vars, [key]: '' }, publicLocal), key).toThrow(key)
    }
    const publicS3 = loadMedia({
      MEDIA_DRIVER: 's3',
      MEDIA_PUBLIC_BASE_URL: 'https://media.zurupos.com',
      MEDIA_S3_ENDPOINT: 'https://acc.r2.cloudflarestorage.com',
      MEDIA_S3_BUCKET: 'zurupos-media',
      MEDIA_S3_ACCESS_KEY_ID: 'k',
      MEDIA_S3_SECRET_ACCESS_KEY: 's',
    })
    expect(() => loadPrivateMedia({ ...vars, MEDIA_PRIVATE_S3_BUCKET: 'zurupos-media' }, publicS3)).toThrow(
      /public media bucket/,
    )
  })
})

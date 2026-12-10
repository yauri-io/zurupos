// MEDIA_PRIVATE_DRIVER=local: a folder the API never serves (config refuses one
// inside MEDIA_LOCAL_DIR). For development, tests and the rehearsal.
import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { assertPrivateKey, type PrivateStore } from './private-store.js'

const pathOf = (dir: string, key: string) => {
  assertPrivateKey(key)
  return join(resolve(dir), key)
}

export const createPrivateLocalStore = (dir: string): PrivateStore => ({
  put: async (key, body) => {
    const path = pathOf(dir, key)
    await mkdir(dirname(path), { recursive: true })
    const tmp = `${path}.${randomBytes(6).toString('hex')}.tmp`
    await writeFile(tmp, body)
    await rename(tmp, path)
  },
  get: async (key) => {
    try {
      return await readFile(pathOf(dir, key))
    } catch (err) {
      if ((err as { code?: string }).code === 'ENOENT') return null
      throw err
    }
  },
  delete: async (key) => {
    await rm(pathOf(dir, key), { force: true })
  },
})

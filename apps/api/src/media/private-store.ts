// Private uploads (SPEC §19.7): transfer receipt photos. A separate store from
// the public media (store.ts): no public URL, a folder nothing serves or a
// bucket of its own, and keys under `p/` that the public store refuses.
export type PrivateStore = {
  put: (key: string, body: Buffer) => Promise<void>
  // null when the object isn't there (for the operator console, B3).
  get: (key: string) => Promise<Buffer | null>
  delete: (key: string) => Promise<void>
}

export const PRIVATE_CONTENT_TYPE = 'image/webp'

// `p/<storage_key>.webp`; storage_key is 32 random hex characters.
export const PRIVATE_KEY = /^p\/[0-9a-f]{32}\.webp$/

export const privateKey = (storageKey: string): string => {
  const key = `p/${storageKey}.webp`
  if (!PRIVATE_KEY.test(key)) throw new Error('privateKey: malformed storage key')
  return key
}

export const assertPrivateKey = (key: string): void => {
  if (!PRIVATE_KEY.test(key)) throw new Error('private store: refusing a malformed object key')
}

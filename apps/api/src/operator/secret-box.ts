// AES-256-GCM for the operators' TOTP secrets, keyed by OPERATOR_TOTP_KEY, so a
// database dump alone can't produce codes. Layout: 12-byte IV, 16-byte tag, data.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

export const seal = (key: Buffer, plain: Buffer): Buffer => {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const data = Buffer.concat([cipher.update(plain), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), data])
}

export const open = (key: Buffer, sealed: Buffer): Buffer => {
  const decipher = createDecipheriv('aes-256-gcm', key, sealed.subarray(0, 12))
  decipher.setAuthTag(sealed.subarray(12, 28))
  return Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()])
}

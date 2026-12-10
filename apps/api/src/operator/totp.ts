// TOTP (RFC 6238: SHA-1, 30 s steps, 6 digits), what every authenticator app
// reads from an otpauth:// link. The secret is stored encrypted (secret-box.ts).
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

const STEP_SECONDS = 30
const DIGITS = 6
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export const base32Encode = (buf: Buffer): string => {
  let bits = 0
  let value = 0
  let out = ''
  for (const byte of buf) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += ALPHABET.charAt((value >>> (bits - 5)) & 31)
      bits -= 5
    }
  }
  if (bits > 0) out += ALPHABET.charAt((value << (5 - bits)) & 31)
  return out
}

export const base32Decode = (text: string): Buffer => {
  const clean = text.toUpperCase().replace(/[\s=-]/g, '')
  let bits = 0
  let value = 0
  const out: number[] = []
  for (const ch of clean) {
    const i = ALPHABET.indexOf(ch)
    if (i < 0) throw new Error('base32: invalid character')
    value = (value << 5) | i
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255)
      bits -= 8
    }
  }
  return Buffer.from(out)
}

export const newTotpSecret = (): Buffer => randomBytes(20)

export const stepAt = (ms: number): number => Math.floor(ms / 1000 / STEP_SECONDS)

export const codeAt = (secret: Buffer, step: number): string => {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const mac = createHmac('sha1', secret).update(counter).digest()
  const offset = (mac[mac.length - 1] ?? 0) & 0xf
  const n = (mac.readUInt32BE(offset) & 0x7fffffff) % 10 ** DIGITS
  return String(n).padStart(DIGITS, '0')
}

// The step a code matches, one step either side of now for clock drift; null
// when none. The caller refuses a step it has seen before (replay).
export const matchStep = (secret: Buffer, code: string, nowMs: number): number | null => {
  if (!/^[0-9]{6}$/.test(code)) return null
  const now = stepAt(nowMs)
  for (const step of [now, now - 1, now + 1]) {
    const expected = Buffer.from(codeAt(secret, step))
    if (timingSafeEqual(expected, Buffer.from(code))) return step
  }
  return null
}

export const otpauthUri = (secret: Buffer, account: string, issuer = 'ZuruPOS Ops'): string =>
  `otpauth://totp/${encodeURIComponent(`${issuer}:${account}`)}?secret=${base32Encode(secret)}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=${DIGITS}&period=${STEP_SECONDS}`

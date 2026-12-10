// RFC 6238 test vectors (SHA-1), the replay window, and the secret box.
import { randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { open, seal } from '../../src/operator/secret-box.js'
import { base32Decode, base32Encode, codeAt, matchStep, otpauthUri, stepAt } from '../../src/operator/totp.js'

const RFC_SECRET = Buffer.from('12345678901234567890')

describe('TOTP', () => {
  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1111111111, '050471'],
    [1234567890, '005924'],
    [2000000000, '279037'],
  ])('RFC 6238 at %i s → %s', (seconds, code) => {
    expect(codeAt(RFC_SECRET, stepAt(seconds * 1000))).toBe(code)
  })

  it('accepts one step either side for clock drift, nothing further', () => {
    const now = 1_765_000_000_000
    const step = stepAt(now)
    expect(matchStep(RFC_SECRET, codeAt(RFC_SECRET, step), now)).toBe(step)
    expect(matchStep(RFC_SECRET, codeAt(RFC_SECRET, step - 1), now)).toBe(step - 1)
    expect(matchStep(RFC_SECRET, codeAt(RFC_SECRET, step + 1), now)).toBe(step + 1)
    expect(matchStep(RFC_SECRET, codeAt(RFC_SECRET, step - 2), now)).toBeNull()
    expect(matchStep(RFC_SECRET, '12345', now)).toBeNull()
    expect(matchStep(RFC_SECRET, 'abcdef', now)).toBeNull()
  })

  it('base32 round-trips and the otpauth link carries the secret', () => {
    const secret = randomBytes(20)
    expect(base32Decode(base32Encode(secret))).toEqual(secret)
    expect(base32Encode(RFC_SECRET)).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ')
    expect(otpauthUri(RFC_SECRET, 'me@zurupos.test')).toBe(
      'otpauth://totp/ZuruPOS%20Ops%3Ame%40zurupos.test?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=ZuruPOS%20Ops&algorithm=SHA1&digits=6&period=30',
    )
  })
})

describe('secret box', () => {
  it('seals with a fresh IV and refuses a tampered or wrongly keyed box', () => {
    const key = randomBytes(32)
    const a = seal(key, RFC_SECRET)
    expect(seal(key, RFC_SECRET).equals(a)).toBe(false)
    expect(open(key, a)).toEqual(RFC_SECRET)
    const bad = Buffer.from(a)
    bad[bad.length - 1] = (bad[bad.length - 1] ?? 0) ^ 1
    expect(() => open(key, bad)).toThrow()
    expect(() => open(randomBytes(32), a)).toThrow()
  })
})

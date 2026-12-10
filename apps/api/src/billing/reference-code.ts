// A shop's transfer reference (SPEC §19.4): ZURU- + 4 Crockford base32
// characters, without I, L, O and U so it reads back unambiguously from a
// transfer note. Not a secret; it only has to be unique (32^4 ≈ 1 million).
import { randomInt } from 'node:crypto'

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

export const REFERENCE_CODE = /^ZURU-[0-9A-HJKMNP-TV-Z]{4}$/

export const newReferenceCode = (): string =>
  `ZURU-${Array.from({ length: 4 }, () => CROCKFORD.charAt(randomInt(CROCKFORD.length))).join('')}`

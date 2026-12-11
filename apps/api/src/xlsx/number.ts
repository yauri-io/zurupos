// A numeric cell's stored value (`<v>`) is the text of a double: "25000",
// "0.3", "1.8E-2", or a formula's float residue like "0.30000000000000004".
// It is turned into a plain decimal string rounded to 15 significant digits
// (what Excel itself shows), with string and bigint arithmetic only, so no
// money or quantity ever passes through a float.

const NUMBER = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/
const SIGNIFICANT = 15

export const normalizeNumber = (raw: string): string | null => {
  const m = NUMBER.exec(raw.trim())
  if (!m) return null
  const [, sign = '', whole = '', frac = '', exp = '0'] = m
  if (whole === '' && frac === '') return null
  if (Math.abs(Number(exp)) > 400) return null
  let digits = `${whole}${frac}`.replace(/^0+/, '')
  let scale = BigInt(exp) - BigInt(frac.length) // value = digits × 10^scale
  if (digits === '') return '0'
  if (digits.length > SIGNIFICANT) {
    const dropped = digits.length - SIGNIFICANT
    const roundUp = (digits[SIGNIFICANT] ?? '0') >= '5'
    let kept = BigInt(digits.slice(0, SIGNIFICANT))
    if (roundUp) kept += 1n
    digits = kept.toString()
    scale += BigInt(dropped)
  }
  // Trailing zeros move into the exponent.
  const trimmed = digits.replace(/0+$/, '')
  scale += BigInt(digits.length - trimmed.length)
  digits = trimmed
  let text: string
  if (scale >= 0n) {
    text = digits + '0'.repeat(Number(scale))
  } else {
    const point = digits.length + Number(scale)
    text = point > 0 ? `${digits.slice(0, point)}.${digits.slice(point)}` : `0.${'0'.repeat(-point)}${digits}`
  }
  return sign === '-' ? `-${text}` : text
}

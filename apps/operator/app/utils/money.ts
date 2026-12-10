// The console's one IDR formatter (CLAUDE.md): whole rupiah → "Rp 25.000".
const grouping = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 })

export const formatIdr = (rupiah: number): string => {
  if (!Number.isSafeInteger(rupiah)) throw new Error(`formatIdr: not a whole rupiah amount: ${rupiah}`)
  const sign = rupiah < 0 ? '-' : ''
  return `${sign}Rp ${grouping.format(Math.abs(rupiah))}`
}

// What the operator typed ("120.000", "Rp 120000") → whole rupiah, or null.
export const parseRupiah = (input: string): number | null => {
  const digits = input.replace(/^\s*rp\.?\s*/i, '').replace(/[.\s]/g, '')
  if (!/^\d{1,12}$/.test(digits)) return null
  return Number(digits)
}

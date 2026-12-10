// The subscription price (D-058, SPEC §19.7): Rp 120.000 a month. The yearly
// price isn't in the public repo; it comes from BILLING_YEARLY_PRICE.
export const MONTHLY_PRICE = 120_000n

export type ClaimMonths = 1 | 12

// What a claim of `months` must have transferred, or null when it can't be
// claimed (12 months without a yearly offer or price).
export const claimAmount = (
  months: ClaimMonths,
  yearly: { offered: boolean; price: bigint | null },
): bigint | null => {
  if (months === 1) return MONTHLY_PRICE
  return yearly.offered && yearly.price !== null ? yearly.price : null
}

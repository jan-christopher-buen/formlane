export type DiscountDefinition = {
  code: string
  percent: number
  active: boolean
  expiresAt: Date | null
}

/** Evaluate eligibility using an authoritative redemption lookup supplied by the caller. */
export function eligibleDiscount(
  discount: DiscountDefinition | null,
  now: Date,
  alreadyRedeemed: boolean,
): number | null {
  if (
    !discount ||
    !discount.active ||
    alreadyRedeemed ||
    (discount.expiresAt && discount.expiresAt <= now) ||
    !Number.isInteger(discount.percent) ||
    discount.percent < 1 ||
    discount.percent > 100
  )
    return null
  return discount.percent
}

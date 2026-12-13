/** All monetary amounts are integer centavos. Shipping is based on pre-discount merchandise. */
export function calculateTotals(subtotal: number, discountPercent = 0) {
  if (
    !Number.isSafeInteger(subtotal) ||
    subtotal < 0 ||
    subtotal > Math.floor(Number.MAX_SAFE_INTEGER / 100) ||
    !Number.isInteger(discountPercent) ||
    discountPercent < 0 ||
    discountPercent > 100
  )
    throw new Error('Invalid checkout pricing input')
  const discountAmount = Math.round((subtotal * discountPercent) / 100)
  const shipping = subtotal >= 200_000 ? 0 : 12_000
  const total = subtotal - discountAmount + shipping
  if (!Number.isSafeInteger(total)) throw new Error('Invalid checkout total')
  return { subtotal, discountAmount, shipping, total }
}

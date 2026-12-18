export function validateAdjustment(
  quantity: string,
  direction: string,
  baseline: { quantity: number } | null,
  reason: string,
  notes: string,
) {
  const amount = Number(quantity),
    adjustment = direction === 'add' ? amount : -amount,
    after = baseline ? baseline.quantity + adjustment : NaN
  const quantityError = !quantity
    ? ''
    : !/^\d+$/.test(quantity) ||
        !Number.isSafeInteger(amount) ||
        amount <= 0 ||
        amount > 2147483647
      ? 'Enter a positive whole number up to 2,147,483,647.'
      : after < 0
        ? 'Removal exceeds the available stock.'
        : after > 2147483647
          ? 'The resulting stock exceeds the maximum quantity.'
          : ''
  const valid =
    /^\d+$/.test(quantity) &&
    Number.isSafeInteger(amount) &&
    amount > 0 &&
    amount <= 2147483647 &&
    after >= 0 &&
    after <= 2147483647 &&
    !!reason.trim() &&
    reason.trim().length <= 100 &&
    notes.trim().length <= 500
  return { adjustment, after, quantityError, valid }
}

import type { CartLine } from '../shopping/state'
export type DeviceItems = { wishlist: string[]; cart: CartLine[] }
export type Resolution = Record<string, 'keep' | 'subtract'>
/** Only overlapping entries need a decision; unrelated device edits are preserved. */
export function overlapKeys(imported: DeviceItems, current: DeviceItems) {
  const saved = new Set(imported.wishlist)
  const variants = new Set(imported.cart.map((x) => x.variantId))
  return [
    ...current.wishlist.filter((x) => saved.has(x)).map((x) => `wishlist:${x}`),
    ...current.cart
      .filter((x) => variants.has(x.variantId))
      .map((x) => `cart:${x.variantId}`),
  ]
}
export function resolveImport(
  imported: DeviceItems,
  current: DeviceItems,
  choices: Resolution,
): DeviceItems {
  if (overlapKeys(imported, current).some((key) => !choices[key]))
    throw new Error('Choose how to handle each overlapping item.')
  const old = new Map(
    imported.cart.map((line) => [line.variantId, line.quantity]),
  )
  return {
    wishlist: current.wishlist.filter(
      (slug) => choices[`wishlist:${slug}`] !== 'subtract',
    ),
    cart: current.cart
      .map((line) => ({
        ...line,
        quantity:
          choices[`cart:${line.variantId}`] === 'subtract'
            ? Math.max(0, line.quantity - (old.get(line.variantId) ?? 0))
            : line.quantity,
      }))
      .filter((line) => line.quantity > 0),
  }
}

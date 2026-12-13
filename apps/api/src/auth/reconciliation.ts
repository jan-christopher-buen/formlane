import { z } from 'zod'
const slug = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
const variant = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[a-zA-Z0-9-]+$/)
export const guestShoppingSchema = z
  .object({
    wishlist: z
      .array(slug)
      .max(100)
      .refine((values) => new Set(values).size === values.length),
    cart: z
      .array(
        z
          .object({
            variantId: variant,
            quantity: z.number().int().min(1).max(20),
          })
          .strict(),
      )
      .max(50)
      .refine(
        (values) =>
          new Set(values.map((x) => x.variantId)).size === values.length,
      ),
  })
  .strict()
export type GuestShopping = z.infer<typeof guestShoppingSchema>
export function combineShopping(account: GuestShopping, guest: GuestShopping) {
  const wishlist = [...new Set([...account.wishlist, ...guest.wishlist])]
  const lines = new Map(account.cart.map((x) => [x.variantId, x.quantity]))
  for (const item of guest.cart)
    lines.set(item.variantId, (lines.get(item.variantId) || 0) + item.quantity)
  const cart = [...lines].map(([variantId, quantity]) => ({
    variantId,
    quantity,
  }))
  const conflicts: string[] = []
  if (wishlist.length > 100)
    conflicts.push('The combined wishlist exceeds 100 items.')
  if (cart.length > 50) conflicts.push('The combined bag exceeds 50 variants.')
  if (cart.some((x) => x.quantity > 20))
    conflicts.push(
      'A combined variant exceeds 20 units. Adjust the bags before combining.',
    )
  return { wishlist, cart, conflicts }
}
export function canonicalGuest(guest: GuestShopping) {
  return JSON.stringify({
    wishlist: [...guest.wishlist].sort(),
    cart: [...guest.cart].sort((a, b) =>
      a.variantId.localeCompare(b.variantId),
    ),
  })
}

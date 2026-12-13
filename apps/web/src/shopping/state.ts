import { z } from 'zod'

export const MAX_LINES = 50
export const MAX_QUANTITY = 20
const slug = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
const id = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[a-zA-Z0-9-]+$/)
export const cartSchema = z
  .array(
    z
      .object({
        variantId: id,
        quantity: z.number().int().min(1).max(MAX_QUANTITY),
      })
      .strict(),
  )
  .max(MAX_LINES)
  .refine((x) => new Set(x.map((v) => v.variantId)).size === x.length)
export const wishlistSchema = z
  .array(slug)
  .max(100)
  .refine((x) => new Set(x).size === x.length)
export type CartLine = z.infer<typeof cartSchema>[number]
export type Action =
  | { type: 'add'; id: string }
  | { type: 'quantity'; id: string; quantity: number }
  | { type: 'remove'; id: string }
  | { type: 'replace'; lines: CartLine[] }
export function cartReducer(state: CartLine[], action: Action): CartLine[] {
  if (action.type === 'replace') return action.lines
  if (action.type === 'remove')
    return state.filter((x) => x.variantId !== action.id)
  if (action.type === 'quantity')
    return Number.isInteger(action.quantity) &&
      action.quantity >= 1 &&
      action.quantity <= MAX_QUANTITY
      ? state.map((x) =>
          x.variantId === action.id ? { ...x, quantity: action.quantity } : x,
        )
      : state
  const current = state.find((x) => x.variantId === action.id)
  if (current)
    return current.quantity < MAX_QUANTITY
      ? state.map((x) =>
          x.variantId === action.id ? { ...x, quantity: x.quantity + 1 } : x,
        )
      : state
  return state.length < MAX_LINES
    ? [...state, { variantId: action.id, quantity: 1 }]
    : state
}
export type WishlistAction =
  { type: 'toggle'; slug: string } | { type: 'replace'; slugs: string[] }
export function wishlistReducer(
  state: string[],
  action: WishlistAction,
): string[] {
  if (action.type === 'replace') return action.slugs
  if (state.includes(action.slug)) return state.filter((x) => x !== action.slug)
  return state.length < 100 ? [...state, action.slug] : state
}
export const CART_KEY = 'formlane.cart.v1'
export const WISHLIST_KEY = 'formlane.wishlist.v1'
export function readStored<T>(
  raw: string | null,
  schema: z.ZodType<T>,
  fallback: T,
): T {
  try {
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as { version?: unknown; data?: unknown }
    if (parsed.version !== 1) return fallback
    const result = schema.safeParse(parsed.data)
    return result.success ? result.data : fallback
  } catch {
    return fallback
  }
}
export function loadStored<T>(
  key: string,
  schema: z.ZodType<T>,
  fallback: T,
): T {
  try {
    return readStored(localStorage.getItem(key), schema, fallback)
  } catch {
    return fallback
  }
}

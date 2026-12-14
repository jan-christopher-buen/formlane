import { z } from 'zod'
export const itemSchema = z.object({
  variantId: z.string(),
  productName: z.string(),
  productSlug: z.string(),
  sku: z.string(),
  color: z.string(),
  size: z.string(),
  imagePath: z.string().nullable(),
  imageAlt: z.string().nullable(),
  quantity: z.number(),
  unitPrice: z.number(),
  lineTotal: z.number(),
})
export const totalsSchema = z.object({
  items: z.array(itemSchema),
  subtotal: z.number(),
  discountAmount: z.number(),
  shipping: z.number(),
  total: z.number(),
  discountCode: z.string().nullable(),
})
export const quoteSchema = totalsSchema.extend({
  version: z.number(),
  quoteHash: z.string(),
  currency: z.literal('PHP'),
})
export const orderSchema = totalsSchema.extend({
  reference: z.string().regex(/^FL-[A-F0-9]{24}$/),
  fullName: z.string(),
  email: z.string(),
  mobile: z.string(),
  street: z.string(),
  barangay: z.string(),
  city: z.string(),
  region: z.string(),
  postalCode: z.string(),
  status: z.string(),
  paymentStatus: z.string(),
  history: z.array(z.object({ status: z.string(), createdAt: z.string() })),
})
export type Summary = z.infer<typeof totalsSchema>
export type Address = {
  fullName: string
  mobile: string
  street: string
  barangay: string
  city: string
  region: string
  postalCode: string
}
export const emptyAddress: Address = {
  fullName: '',
  mobile: '',
  street: '',
  barangay: '',
  city: '',
  region: '',
  postalCode: '',
}
export function addressErrors(
  address: Address,
): Partial<Record<keyof Address, string>> {
  const errors: Partial<Record<keyof Address, string>> = {}
  for (const key of Object.keys(address) as (keyof Address)[])
    if (
      !address[key].trim() ||
      address[key].trim().length > 120 ||
      [...address[key]].some(
        (x) => x.charCodeAt(0) < 32 || x.charCodeAt(0) === 127,
      )
    )
      errors[key] =
        `Enter a valid ${{ fullName: 'full name', street: 'street address', barangay: 'barangay', city: 'city or municipality', region: 'province or region', postalCode: 'postal code', mobile: 'mobile number' }[key]}.`
  if (
    !/^(?:\+63|63|0)9\d{9}$/.test(
      address.mobile.trim().replace(/[\s-]/g, ''),
    ) ||
    address.mobile.trim().length > 24
  )
    errors.mobile = 'Enter a valid Philippine mobile number.'
  if (!/^\d{4}$/.test(address.postalCode.trim()))
    errors.postalCode = 'Enter a four-digit postal code.'
  return errors
}

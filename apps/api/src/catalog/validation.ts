import { z } from 'zod'

const slug = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
const integer = z
  .string()
  .regex(/^(0|[1-9]\d*)$/)
  .transform(Number)
  .refine(Number.isSafeInteger)
export const productSlug = slug
export const listingQuery = z
  .object({
    q: z.string().trim().min(1).max(100).optional(),
    category: slug.optional(),
    type: slug.optional(),
    color: slug.optional(),
    size: z
      .string()
      .min(1)
      .max(40)
      .regex(/^[A-Za-z0-9-]+$/)
      .optional(),
    minPrice: integer.refine((n) => n <= 2147483647).optional(),
    maxPrice: integer.refine((n) => n <= 2147483647).optional(),
    inStock: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
    sort: z
      .enum(['newest', 'price_asc', 'price_desc', 'name_asc'])
      .default('newest'),
    page: integer.refine((n) => n >= 1 && n <= 100000).default(1),
    limit: integer.refine((n) => n >= 1 && n <= 48).default(12),
  })
  .strict()
  .refine(
    (q) =>
      q.minPrice === undefined ||
      q.maxPrice === undefined ||
      q.minPrice <= q.maxPrice,
  )
export type ListingQuery = z.infer<typeof listingQuery>

import { z } from 'zod'
import { categoryId, variantId } from '../products/ids.js'
export { variantId }
const page = z.coerce.number().int().min(1).max(10000).default(1)
const limit = z.coerce.number().int().min(1).max(50).default(20)
export const listQuery = z
  .object({
    page,
    limit,
    search: z.string().trim().max(100).optional(),
    category: categoryId.optional(),
    stock: z.enum(['all', 'low', 'out', 'in']).default('all'),
    sort: z.enum(['name', 'sku', 'quantity']).default('name'),
    direction: z.enum(['asc', 'desc']).default('asc'),
  })
  .strict()
export const historyQuery = z.object({ page, limit }).strict()
export const adjustment = z
  .object({
    version: z.number().int().min(1).max(2147483647),
    adjustment: z
      .number()
      .int()
      .min(-2147483647)
      .max(2147483647)
      .refine((n) => n !== 0),
    reason: z.string().trim().min(1).max(100),
    notes: z.string().trim().max(500).optional(),
    idempotencyKey: z
      .string()
      .min(16)
      .max(128)
      .regex(/^[A-Za-z0-9_-]+$/),
  })
  .strict()
export type ListQuery = z.infer<typeof listQuery>
export type Adjustment = z.infer<typeof adjustment>

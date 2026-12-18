import { z } from 'zod'

export const option = z.object({ id: z.string(), name: z.string() })
export const itemSchema = z.object({
  quantity: z.number().int().nonnegative(),
  version: z.number().int().positive(),
  variant: z.object({
    id: z.string(),
    sku: z.string(),
    active: z.boolean(),
    color: option,
    size: z.object({ name: z.string() }),
    product: z.object({
      name: z.string(),
      status: z.string(),
      category: option,
      images: z.array(z.object({ path: z.string(), alt: z.string() })).max(1),
    }),
  }),
})
export const pagination = z.object({
  page: z.number().int(),
  totalPages: z.number().int(),
  total: z.number().int(),
})
export const listSchema = z.object({
  data: z.array(itemSchema),
  pagination,
  summary: z.object({
    inStock: z.number().int(),
    low: z.number().int(),
    out: z.number().int(),
  }),
})
export const movement = z.object({
  id: z.string(),
  quantityBefore: z.number().int(),
  adjustment: z.number().int(),
  quantityAfter: z.number().int(),
  resultingVersion: z.number().int().nullable(),
  reason: z.string(),
  actorKind: z.string(),
  actorId: z.string().nullable(),
  reference: z.string().nullable(),
  createdAt: z.string(),
})
export const detailSchema = z.object({
  data: itemSchema,
  movements: z.array(movement),
  pagination,
})
export const metaSchema = z.object({
  data: z.object({ categories: z.array(option) }),
})
export type Item = z.infer<typeof itemSchema>
export type Detail = z.infer<typeof detailSchema>
export const intentSchema = z
  .object({
    version: z.number().int().min(1).max(2147483647),
    adjustment: z
      .number()
      .int()
      .min(-2147483647)
      .max(2147483647)
      .refine((n) => n !== 0),
    reason: z.string().trim().min(1).max(100),
    notes: z.string().trim().max(500),
    idempotencyKey: z
      .string()
      .min(16)
      .max(128)
      .regex(/^[A-Za-z0-9_-]+$/),
  })
  .strict()
export type Intent = z.infer<typeof intentSchema>

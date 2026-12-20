import { z } from 'zod'
import { dashboardRange } from '../dashboard.js'

export const reference = z.string().regex(/^FL-[A-F0-9]{24}$/)
export const listQuery = z
  .object({
    page: z.coerce.number().int().min(1).max(10000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    search: z.string().trim().max(100).optional(),
    status: z
      .enum(['CONFIRMED', 'PREPARING', 'SHIPPED', 'DELIVERED', 'CANCELLED'])
      .optional(),
    from: z.string().optional(),
    to: z.string().optional(),
    sort: z
      .enum(['createdAt', 'reference', 'total', 'status'])
      .default('createdAt'),
    direction: z.enum(['asc', 'desc']).default('desc'),
  })
  .strict()
  .refine(
    (q) =>
      (q.from === undefined && q.to === undefined) ||
      (!!q.from && !!q.to && !!dashboardRange(q.from, q.to)),
  )
export const transition = z
  .object({
    version: z.number().int().min(1).max(2147483647),
    status: z.enum(['PREPARING', 'SHIPPED', 'DELIVERED', 'CANCELLED']),
    reason: z.string().trim().max(500).optional(),
    idempotencyKey: z
      .string()
      .min(16)
      .max(128)
      .regex(/^[A-Za-z0-9_-]+$/),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.status === 'CANCELLED' && !value.reason)
      ctx.addIssue({
        code: 'custom',
        path: ['reason'],
        message: 'Cancellation reason is required.',
      })
    if (value.status !== 'CANCELLED' && value.reason)
      ctx.addIssue({
        code: 'custom',
        path: ['reason'],
        message: 'Reason is only accepted for cancellation.',
      })
  })
export type ListQuery = z.infer<typeof listQuery>
export type Transition = z.infer<typeof transition>

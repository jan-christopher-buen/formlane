import { z } from 'zod'

const cents = z
  .string()
  .regex(/^(0|[1-9]\d*)$/)
  .max(40)
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`)
    return (
      Number.isFinite(parsed.getTime()) &&
      parsed.toISOString().slice(0, 10) === value
    )
  })
const count = z.number().int().nonnegative().safe()
export const dashboardSchema = z
  .object({
    status: z.literal(200),
    identity: z.object({ id: z.string().min(1), firstName: z.string() }),
    range: z.object({ from: day, to: day }),
    totals: z.object({
      sales: cents,
      average: cents,
      count,
      lowStockCount: count,
      outOfStockCount: count,
    }),
    daily: z
      .array(z.object({ date: day, sales: cents }))
      .min(1)
      .max(366),
    stock: z
      .array(
        z.object({
          quantity: z.number().int().min(1).max(5),
          variant: z.object({
            id: z.string().min(1),
            color: z.object({ name: z.string() }),
            size: z.object({ name: z.string() }),
            product: z.object({
              name: z.string(),
              images: z
                .array(z.object({ path: z.string(), alt: z.string() }))
                .max(1),
            }),
          }),
        }),
      )
      .max(5),
    recent: z
      .array(
        z.object({
          id: z.string().min(1),
          reference: z.string(),
          fullName: z.string(),
          status: z.enum([
            'CONFIRMED',
            'PREPARING',
            'SHIPPED',
            'DELIVERED',
            'CANCELLED',
          ]),
          total: count,
        }),
      )
      .max(5),
  })
  .refine(({ range, daily }) => {
    const from = Date.parse(`${range.from}T00:00:00Z`)
    const to = Date.parse(`${range.to}T00:00:00Z`)
    return (
      to >= from &&
      (to - from) / 86400000 + 1 === daily.length &&
      daily.every(
        (entry, index) =>
          Date.parse(`${entry.date}T00:00:00Z`) === from + index * 86400000,
      )
    )
  })
export const activitySchema = z.object({
  data: z
    .array(
      z.object({
        id: z.string().min(1),
        action: z.enum(['ADMIN_ROLE_GRANTED', 'ADMIN_ROLE_REVOKED']),
        actorKind: z.enum(['ADMIN', 'LOCAL_PROVISIONER']),
        resourceId: z.string(),
        createdAt: z
          .string()
          .refine((value) => Number.isFinite(Date.parse(value))),
      }),
    )
    .max(50),
  pagination: z.object({
    page: z.number().int().min(1).max(10000),
    limit: z.number().int().min(1).max(50),
    total: count,
    totalPages: count,
  }),
})
export type Dashboard = z.infer<typeof dashboardSchema>
export type Activity = z.infer<typeof activitySchema>

import type { Prisma } from '@prisma/client'
import { z } from 'zod'
import { productId, variantId } from './ids.js'
const event = z
  .object({
    actorId: z.string().cuid(),
    action: z.enum([
      'PRODUCT_CREATED',
      'PRODUCT_UPDATED',
      'PRODUCT_PUBLISHED',
      'PRODUCT_ARCHIVED',
      'PRODUCT_RESTORED',
      'VARIANT_CREATED',
      'VARIANT_UPDATED',
    ]),
    resourceType: z.enum(['PRODUCT', 'VARIANT']),
    resourceId: z.union([productId, variantId]),
  })
  .strict()
  .refine((item) =>
    item.resourceType === 'PRODUCT'
      ? productId.safeParse(item.resourceId).success &&
        item.action.startsWith('PRODUCT_')
      : variantId.safeParse(item.resourceId).success &&
        item.action.startsWith('VARIANT_'),
  )
export async function recordProductActivity(
  tx: Prisma.TransactionClient,
  input: z.infer<typeof event>,
) {
  const item = event.parse(input)
  await tx.adminActivity.create({
    data: {
      actorKind: 'ADMIN',
      actorId: item.actorId,
      action: item.action,
      resourceType: item.resourceType,
      resourceId: item.resourceId,
      summary: {},
    },
  })
}

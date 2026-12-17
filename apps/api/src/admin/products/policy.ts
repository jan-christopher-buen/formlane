import type { Prisma } from '@prisma/client'
import { detailInclude } from './repository.js'
import { ProductError } from './errors.js'
export function ensurePublishable(
  product: Prisma.ProductGetPayload<{ include: typeof detailInclude }>,
) {
  if (
    !product.name.trim() ||
    !product.description.trim() ||
    !product.materials.trim() ||
    !product.careInstructions.trim() ||
    product.price <= 0 ||
    !product.category.active ||
    !product.images.length ||
    !product.images[0]?.path ||
    !product.images[0]?.alt.trim() ||
    !product.variants.some((v) => v.active)
  )
    throw new ProductError(
      422,
      'Product needs complete details, an active category, primary image and active variant.',
    )
}

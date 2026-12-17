import type { PrismaClient } from '@prisma/client'
import { checked, detailInclude } from '../admin/products/repository.js'
import { ProductError } from '../admin/products/errors.js'
import { write } from '../admin/products/service.js'
import { recordProductActivity } from '../admin/products/activity.js'
import { processImage, InvalidImageError } from './process.js'
import type { ImageStorage } from './storage.js'
import type { Upload } from './upload.js'

type Session = { id: string; customerId: string }
export async function attachImages(
  db: PrismaClient,
  session: Session,
  productId: string,
  upload: Upload,
  storage: ImageStorage,
) {
  const keys: string[] = []
  let transactionStarted = false
  try {
    for (const file of upload.files)
      keys.push(await storage.put(await processImage(file)))
    transactionStarted = true
    return await write(db, session, async (tx) => {
      const product = await checked(tx, productId, upload.version)
      const replacements = upload.metadata.flatMap((item) =>
        item.replaceId ? [item.replaceId] : [],
      )
      const owned = new Set(product.images.map((image) => image.id))
      if (
        new Set(replacements).size !== replacements.length ||
        replacements.some((imageId) => !owned.has(imageId))
      )
        throw new ProductError(400, 'Invalid replacement image.')
      if (product.images.length + keys.length - replacements.length > 20)
        throw new ProductError(409, 'Product image limit exceeded.')
      const colors = new Set(product.variants.map((v) => v.colorId))
      if (
        upload.metadata.some(
          (item) => item.colorId && !colors.has(item.colorId),
        )
      )
        throw new ProductError(400, 'Invalid product color.')
      let displayOrder = product.images.length
      for (const [index, key] of keys.entries()) {
        const metadata = upload.metadata[index]!
        const data = {
          path: `/api/product-images/${key}/1600.webp`,
          alt: metadata.alt,
          colorId: metadata.colorId,
        }
        if (metadata.replaceId)
          await tx.productImage.update({
            where: { id: metadata.replaceId },
            data,
          })
        else
          await tx.productImage.create({
            data: { productId, ...data, displayOrder: displayOrder++ },
          })
      }
      const result = await tx.product.update({
        where: { id: productId },
        data: { version: { increment: 1 } },
        include: detailInclude,
      })
      await recordProductActivity(tx, {
        actorId: session.customerId,
        action: 'PRODUCT_UPDATED',
        resourceType: 'PRODUCT',
        resourceId: productId,
      })
      return result
    })
  } catch (error) {
    // Unknown transaction failures may include an ambiguous commit: retain files for offline reconciliation.
    if (!transactionStarted || error instanceof ProductError)
      await Promise.all(keys.map((key) => storage.remove(key).catch(() => {})))
    if (error instanceof InvalidImageError)
      throw new ProductError(400, 'Invalid image.')
    throw error
  }
}

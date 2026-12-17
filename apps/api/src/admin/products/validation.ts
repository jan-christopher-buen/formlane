import { z } from 'zod'
import { categoryId, colorId, productTypeId, sizeId } from './ids.js'
export { productId, variantId } from './ids.js'
const version = z.number().int().min(1).max(2147483646)
const text = (max: number) => z.string().trim().max(max)
const fields = {
  name: text(120).min(1),
  description: text(5000),
  materials: text(2000),
  careInstructions: text(2000),
  price: z.number().int().min(1).max(2147483647),
  categoryId,
  productTypeId,
}
export const createProduct = z
  .object({
    ...fields,
    description: fields.description.default(''),
    materials: fields.materials.default(''),
    careInstructions: fields.careInstructions.default(''),
  })
  .strict()
export const editProduct = z
  .object(fields)
  .partial()
  .extend({ version })
  .strict()
export const transition = z.object({ version }).strict()
const sku = z
  .string()
  .trim()
  .toUpperCase()
  .min(1)
  .max(80)
  .regex(/^[A-Z0-9][A-Z0-9._-]*$/)
export const createVariant = z
  .object({
    productVersion: version,
    sku,
    colorId,
    sizeId,
    active: z.boolean().default(true),
  })
  .strict()
export const editVariant = z
  .object({
    productVersion: version,
    version,
    sku: sku.optional(),
    colorId: colorId.optional(),
    sizeId: sizeId.optional(),
    active: z.boolean().optional(),
  })
  .strict()
export const listQuery = z
  .object({
    q: text(100).min(1).optional(),
    category: categoryId.optional(),
    status: z.enum(['DRAFT', 'ACTIVE', 'ARCHIVED']).optional(),
    sort: z
      .enum(['newest', 'name_asc', 'price_asc', 'price_desc'])
      .default('newest'),
    page: z.coerce.number().int().min(1).max(10000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict()
export type CreateProduct = z.infer<typeof createProduct>
export type EditProduct = z.infer<typeof editProduct>
export type CreateVariant = z.infer<typeof createVariant>
export type EditVariant = z.infer<typeof editVariant>
export type ListQuery = z.infer<typeof listQuery>

export const imageId = z
  .string()
  .min(1)
  .max(120)
  .regex(/^(?:c[a-z0-9]+|seed-image-[a-z0-9]+(?:-[a-z0-9]+)*)$/)
export const manageImages = z
  .object({
    version,
    images: z
      .array(
        z
          .object({
            id: imageId,
            alt: text(200).min(1),
            colorId: colorId.nullable(),
          })
          .strict(),
      )
      .max(20)
      .refine(
        (items) => new Set(items.map((item) => item.id)).size === items.length,
      ),
  })
  .strict()
export type ManageImages = z.infer<typeof manageImages>

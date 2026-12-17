import { z } from 'zod'
const id = z.string().cuid()
const version = z.number().int().min(1).max(2147483646)
const text = (max: number) => z.string().trim().max(max)
const images = z
  .array(
    z
      .object({
        path: z
          .string()
          .max(500)
          .regex(/^\/images\/[a-zA-Z0-9/_-]+\.[a-zA-Z0-9]+$/),
        alt: text(200).min(1),
        colorId: id.nullable().optional(),
      })
      .strict(),
  )
  .max(20)
const fields = {
  name: text(120).min(1),
  description: text(5000),
  materials: text(2000),
  careInstructions: text(2000),
  price: z.number().int().min(1).max(2147483647),
  categoryId: id,
  productTypeId: id,
  images,
}
export const createProduct = z
  .object({
    ...fields,
    description: fields.description.default(''),
    materials: fields.materials.default(''),
    careInstructions: fields.careInstructions.default(''),
    images: images.default([]),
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
    colorId: id,
    sizeId: id,
    active: z.boolean().default(true),
  })
  .strict()
export const editVariant = z
  .object({
    productVersion: version,
    version,
    sku: sku.optional(),
    colorId: id.optional(),
    sizeId: id.optional(),
    active: z.boolean().optional(),
  })
  .strict()
export const productId = id
export const listQuery = z
  .object({
    q: text(100).min(1).optional(),
    category: id.optional(),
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

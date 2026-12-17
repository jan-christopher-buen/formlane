import { z } from 'zod'

// Generated catalog IDs are CUIDs; original catalog seeds use stable, typed IDs.
const generated = z
  .string()
  .max(80)
  .cuid()
  .regex(/^c[a-z0-9]+$/)
const seeded = (entity: string, tail: string) =>
  z
    .string()
    .max(120)
    .regex(new RegExp(`^seed-${entity}-${tail}$`))
const slug = '[a-z0-9]+(?:-[a-z0-9]+)*'
export const productId = z.union([generated, seeded('product', slug)])
export const variantId = z.union([generated, seeded('variant', slug)])
export const categoryId = z.union([generated, seeded('category', slug)])
export const productTypeId = z.union([generated, seeded('type', slug)])
export const colorId = z.union([generated, seeded('color', slug)])
export const sizeId = z.union([generated, seeded('size', '(?:S|M|L|ONE)')])

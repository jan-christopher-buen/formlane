import { Router } from 'express'
import type { PrismaClient } from '@prisma/client'
import { z } from 'zod'

const variantId = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[a-zA-Z0-9-]+$/)
const slug = z
  .string()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
export const cartInput = z
  .object({
    lines: z
      .array(
        z
          .object({ variantId, quantity: z.number().int().min(1).max(20) })
          .strict(),
      )
      .max(50),
  })
  .strict()
  .refine(
    ({ lines }) => new Set(lines.map((x) => x.variantId)).size === lines.length,
  )
const wishlistInput = z
  .object({ slugs: z.array(slug).max(100) })
  .strict()
  .refine(({ slugs }) => new Set(slugs).size === slugs.length)
const publicProduct = () => ({
  status: 'ACTIVE' as const,
  publishedAt: { lte: new Date() },
  category: { active: true },
  variants: { some: { active: true } },
})

export async function quoteCart(
  db: PrismaClient,
  lines: z.infer<typeof cartInput>['lines'],
) {
  const variants = await db.productVariant.findMany({
    where: {
      id: { in: lines.map((x) => x.variantId) },
      active: true,
      product: publicProduct(),
    },
    select: {
      id: true,
      color: { select: { name: true } },
      size: { select: { name: true, code: true } },
      inventory: { select: { quantity: true } },
      product: {
        select: {
          name: true,
          slug: true,
          price: true,
          images: {
            select: { path: true, alt: true },
            orderBy: [{ displayOrder: 'asc' }, { id: 'asc' }],
            take: 1,
          },
        },
      },
    },
  })
  const byId = new Map(variants.map((v) => [v.id, v]))
  let subtotal = 0
  const data = lines.map((line) => {
    const v = byId.get(line.variantId)
    if (!v)
      return {
        variantId: line.variantId,
        quantity: line.quantity,
        status: 'unavailable' as const,
      }
    const total = v.product.price * line.quantity
    const status =
      (v.inventory?.quantity ?? 0) >= line.quantity
        ? ('available' as const)
        : ('insufficient' as const)
    if (status === 'available') subtotal += total
    return {
      variantId: line.variantId,
      quantity: line.quantity,
      status,
      product: {
        name: v.product.name,
        slug: v.product.slug,
        price: v.product.price,
        image: v.product.images[0] ?? null,
      },
      color: v.color.name,
      size: v.size.name,
      lineTotal: total,
    }
  })
  return { data, subtotal, currency: 'PHP' as const }
}

export function shoppingRouter(db: PrismaClient) {
  const router = Router()
  router.post('/cart/validate', async (req, res) => {
    const parsed = cartInput.safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid input' })
      return
    }
    res.json(await quoteCart(db, parsed.data.lines))
  })
  router.post('/wishlist/products', async (req, res) => {
    const parsed = wishlistInput.safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid input' })
      return
    }
    const products = await db.product.findMany({
      where: { ...publicProduct(), slug: { in: parsed.data.slugs } },
      select: {
        name: true,
        slug: true,
        price: true,
        category: { select: { name: true, slug: true } },
        productType: { select: { name: true, slug: true } },
        images: {
          select: { path: true, alt: true },
          orderBy: [{ displayOrder: 'asc' }, { id: 'asc' }],
          take: 1,
        },
        variants: {
          where: { active: true, inventory: { is: { quantity: { gt: 0 } } } },
          select: { id: true },
          take: 1,
        },
      },
    })
    res.json({
      data: products.map((p) => ({
        name: p.name,
        slug: p.slug,
        price: p.price,
        currency: 'PHP',
        category: p.category,
        productType: p.productType,
        image: p.images[0] ?? null,
        available: p.variants.length > 0,
      })),
    })
  })
  return router
}

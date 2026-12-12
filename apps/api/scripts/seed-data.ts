import type { PrismaClient } from '@prisma/client'
const entries = [
  ['Cotton Shirt', 149000, 'women', 'shirts'],
  ['Relaxed Tee', 79000, 'men', 't-shirts'],
  ['Pleated Trousers', 189000, 'women', 'trousers'],
  ['Canvas Tote', 99000, 'accessories', 'bags'],
  ['Linen Camp Shirt', 169000, 'men', 'shirts'],
  ['Ribbed Tank', 69000, 'women', 't-shirts'],
  ['Everyday Oxford', 179000, 'men', 'shirts'],
  ['A-Line Midi Skirt', 159000, 'women', 'skirts'],
  ['Straight Leg Trousers', 199000, 'men', 'trousers'],
  ['Poplin Day Dress', 219000, 'women', 'dresses'],
  ['Utility Overshirt', 229000, 'men', 'outerwear'],
  ['Cotton Wrap Dress', 229000, 'women', 'dresses'],
  ['Drawstring Shorts', 119000, 'men', 'shorts'],
  ['Denim Midi Skirt', 179000, 'women', 'skirts'],
  ['Boxy Pocket Tee', 89000, 'men', 't-shirts'],
  ['Soft Twill Jacket', 249000, 'women', 'outerwear'],
  ['Canvas Crossbody', 129000, 'accessories', 'bags'],
  ['Six Panel Cap', 69000, 'accessories', 'caps'],
  ['Woven Belt', 79000, 'accessories', 'belts'],
  ['Linen Shorts', 139000, 'women', 'shorts'],
  ['Lightweight Chore Coat', 259000, 'men', 'outerwear'],
  ['Ribbed Long Sleeve Tee', 109000, 'women', 't-shirts'],
  ['Relaxed Chino Shorts', 139000, 'men', 'shorts'],
  ['Leather Loop Belt', 119000, 'accessories', 'belts'],
] as const
const title = (value: string) =>
  value
    .split('-')
    .map((s) => s[0]!.toUpperCase() + s.slice(1))
    .join(' ')
export async function seedCatalog(db: PrismaClient) {
  await db.$transaction(async (tx) => {
    for (const [order, slug] of ['women', 'men', 'accessories'].entries()) {
      const id = `seed-category-${slug}`
      const existing = await tx.category.findUnique({ where: { slug } })
      if (existing && existing.id !== id)
        throw new Error('Seed category conflicts with existing data')
      await tx.category.upsert({
        where: { id },
        create: { id, slug, name: title(slug), displayOrder: order },
        update: {},
      })
    }
    for (const slug of new Set(entries.map((e) => e[3]))) {
      const id = `seed-type-${slug}`
      const existing = await tx.productType.findUnique({ where: { slug } })
      if (existing && existing.id !== id)
        throw new Error('Seed product type conflicts with existing data')
      await tx.productType.upsert({
        where: { id },
        create: { id, slug, name: title(slug) },
        update: {},
      })
    }
    for (const [slug, name, hex] of [
      ['ink', 'Ink', '#24292D'],
      ['sand', 'Sand', '#C6B99E'],
    ] as const) {
      const id = `seed-color-${slug}`
      const existing = await tx.color.findUnique({ where: { slug } })
      if (existing && existing.id !== id)
        throw new Error('Seed color conflicts with existing data')
      await tx.color.upsert({
        where: { id },
        create: { id, slug, name, hex },
        update: {},
      })
    }
    for (const [code, name, displayOrder] of [
      ['S', 'Small', 0],
      ['M', 'Medium', 1],
      ['L', 'Large', 2],
      ['ONE', 'One Size', 3],
    ] as const) {
      const id = `seed-size-${code}`
      const existing = await tx.size.findUnique({ where: { code } })
      if (existing && existing.id !== id)
        throw new Error('Seed size conflicts with existing data')
      await tx.size.upsert({
        where: { id },
        create: { id, code, name, displayOrder },
        update: {},
      })
    }
    for (const [index, [name, price, category, type]] of entries.entries()) {
      const slug = name.toLowerCase().replaceAll(' ', '-')
      const id = `seed-product-${slug}`
      const existing = await tx.product.findUnique({ where: { slug } })
      if (existing && existing.id !== id)
        throw new Error('Seed product conflicts with existing data')
      await tx.product.upsert({
        where: { id },
        create: {
          id,
          slug,
          name,
          description: `${name} with an easy silhouette for everyday wear.`,
          materials:
            category === 'accessories'
              ? 'Cotton canvas and durable trims'
              : 'Cotton-rich woven fabric',
          careInstructions: 'Wash cold gently; line dry.',
          price,
          status: 'ACTIVE',
          categoryId: `seed-category-${category}`,
          productTypeId: `seed-type-${type}`,
          publishedAt: new Date(Date.UTC(2026, 0, 24 - index)),
        },
        update: {},
      })
      for (const [i, color] of ['ink', 'sand'].entries()) {
        for (const size of category === 'accessories'
          ? ['ONE']
          : ['S', 'M', 'L']) {
          const suffix =
            size === 'M' || size === 'ONE' ? '' : `-${size.toLowerCase()}`
          const variantId = `seed-variant-${slug}-${color}${suffix}`
          await tx.productVariant.upsert({
            where: { id: variantId },
            create: {
              id: variantId,
              productId: id,
              colorId: `seed-color-${color}`,
              sizeId: `seed-size-${size}`,
              sku: `FL-${String(index + 1).padStart(3, '0')}-${color.toUpperCase()}${suffix.toUpperCase()}`,
            },
            update: {},
          })
          await tx.inventory.upsert({
            where: { variantId },
            create: {
              id: `seed-stock-${slug}-${color}${suffix}`,
              variantId,
              quantity: (index + i) % 6 === 0 ? 0 : 8 + index,
            },
            update: {},
          })
        }
      }
      await tx.productImage.upsert({
        where: { id: `seed-image-${slug}` },
        create: {
          id: `seed-image-${slug}`,
          productId: id,
          path: `/images/products/${slug}/main.webp`,
          alt: `${name} photographed from the front`,
          displayOrder: 0,
        },
        update: {},
      })
    }
  })
}

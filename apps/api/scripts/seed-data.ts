import type { Prisma, PrismaClient } from '@prisma/client'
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
const descriptions = [
  [
    'A crisp, easy shirt with a classic collar and relaxed drape.',
    '100% cotton poplin',
    'Machine wash cold; line dry and iron warm.',
  ],
  [
    'A relaxed crew-neck tee for everyday layering.',
    '100% cotton jersey',
    'Machine wash cold inside out; reshape and dry flat.',
  ],
  [
    'Soft front pleats give these tailored trousers a fluid line.',
    'Polyester and viscose suiting',
    'Gentle cold wash; hang dry and press on low.',
  ],
  [
    'A roomy everyday tote with sturdy shoulder straps.',
    'Heavyweight cotton canvas',
    'Spot clean with a damp cloth; air dry.',
  ],
  [
    'A breezy camp-collar shirt cut for warm days.',
    '100% linen',
    'Gentle cold wash; line dry and iron while damp.',
  ],
  [
    'A close-fitting ribbed tank with a soft stretch.',
    'Cotton and elastane rib knit',
    'Cold gentle wash; dry flat.',
  ],
  [
    'A button-down oxford shirt with a clean, versatile fit.',
    '100% cotton oxford cloth',
    'Machine wash cold; line dry and press warm.',
  ],
  [
    'An A-line midi skirt with an easy flowing shape.',
    'Cotton and viscose twill',
    'Gentle cold wash; hang dry.',
  ],
  [
    'Straight-leg trousers with a neat everyday profile.',
    'Cotton twill with elastane',
    'Machine wash cold inside out; line dry.',
  ],
  [
    'A lightweight poplin dress with a relaxed daytime silhouette.',
    '100% cotton poplin',
    'Machine wash cold; line dry and press warm.',
  ],
  [
    'A utility overshirt with practical patch pockets.',
    'Cotton canvas',
    'Cold wash inside out; line dry.',
  ],
  [
    'A softly structured wrap dress with adjustable ties.',
    '100% cotton',
    'Gentle cold wash; line dry.',
  ],
  [
    'Casual shorts with an adjustable drawstring waist.',
    'Cotton twill',
    'Machine wash cold; line dry.',
  ],
  [
    'A classic denim midi skirt with a straight silhouette.',
    '100% cotton denim',
    'Wash cold inside out with like colors; line dry.',
  ],
  [
    'A boxy crew-neck tee finished with a chest pocket.',
    '100% cotton jersey',
    'Machine wash cold inside out; dry flat.',
  ],
  [
    'A light twill jacket for easy layering.',
    'Cotton twill',
    'Gentle cold wash; line dry.',
  ],
  [
    'A compact crossbody bag with an adjustable strap.',
    'Cotton canvas with webbing strap',
    'Spot clean with a damp cloth; air dry.',
  ],
  [
    'A six-panel cap with a curved brim.',
    'Cotton twill',
    'Spot clean and air dry; do not tumble dry.',
  ],
  [
    'A flexible woven belt for a comfortable fit.',
    'Woven cotton and metal buckle',
    'Spot clean; keep the buckle dry.',
  ],
  [
    'Relaxed linen shorts with a light, breathable feel.',
    '100% linen',
    'Gentle cold wash; line dry and iron while damp.',
  ],
  [
    'A lightweight chore coat with roomy utility pockets.',
    'Cotton canvas',
    'Cold wash inside out; line dry.',
  ],
  [
    'A ribbed long-sleeve tee with a close, comfortable fit.',
    'Cotton and elastane rib knit',
    'Cold gentle wash; dry flat.',
  ],
  [
    'Easy chino shorts with a relaxed leg.',
    'Cotton chino twill',
    'Machine wash cold inside out; line dry.',
  ],
  [
    'A leather belt with a simple loop-through buckle.',
    'Leather with metal buckle',
    'Wipe with a dry cloth; condition leather sparingly.',
  ],
] as const
const title = (value: string) =>
  value
    .split('-')
    .map((s) => s[0]!.toUpperCase() + s.slice(1))
    .join(' ')
export async function seedCatalog(db: PrismaClient) {
  await db.$transaction(seedCatalogInTransaction, { timeout: 30000 })
}

export async function seedCatalogInTransaction(tx: Prisma.TransactionClient) {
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
    const byId = await tx.product.findUnique({ where: { id } })
    if ((existing && existing.id !== id) || (byId && byId.slug !== slug))
      throw new Error('Seed product conflicts with existing data')
    // Existing catalog entries are administrator-owned; never recreate their children.
    if (byId) continue
    await tx.product.create({
      data: {
        id,
        slug,
        name,
        description: descriptions[index]![0],
        materials: descriptions[index]![1],
        careInstructions: descriptions[index]![2],
        price,
        status: 'ACTIVE',
        categoryId: `seed-category-${category}`,
        productTypeId: `seed-type-${type}`,
        publishedAt: new Date(Date.UTC(2026, 0, 24 - index)),
      },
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
        const existingInventory = await tx.inventory.findUnique({
          where: { variantId },
        })
        const inventory = await tx.inventory.upsert({
          where: { variantId },
          create: {
            id: `seed-stock-${slug}-${color}${suffix}`,
            variantId,
            quantity: (index + i) % 6 === 0 ? 0 : 8 + index,
          },
          update: {},
        })
        if (!existingInventory) {
          await tx.inventoryMovement.create({
            data: {
              inventoryId: inventory.id,
              quantityBefore: 0,
              adjustment: inventory.quantity,
              quantityAfter: inventory.quantity,
              resultingVersion: inventory.version,
              reason: 'OPENING_BALANCE',
              actorKind: 'SYSTEM',
            },
          })
        }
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
}

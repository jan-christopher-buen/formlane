import { Prisma, type PrismaClient } from '@prisma/client'
import type { ListingQuery } from './validation.js'

const visible = (now: Date): Prisma.ProductWhereInput => ({
  status: 'ACTIVE',
  publishedAt: { lte: now },
  category: { active: true },
  variants: { some: { active: true } },
})
const variantSelect = {
  id: true,
  color: { select: { name: true, slug: true, hex: true } },
  size: { select: { name: true, code: true, displayOrder: true } },
  inventory: { select: { quantity: true } },
} satisfies Prisma.ProductVariantSelect
const productSelect = {
  name: true,
  slug: true,
  description: true,
  materials: true,
  careInstructions: true,
  price: true,
  category: { select: { name: true, slug: true } },
  productType: { select: { name: true, slug: true } },
  images: {
    select: {
      path: true,
      alt: true,
      displayOrder: true,
      color: { select: { slug: true } },
    },
    orderBy: [{ displayOrder: 'asc' }, { id: 'asc' }],
  },
  variants: {
    where: { active: true },
    select: variantSelect,
    orderBy: [{ size: { displayOrder: 'asc' } }, { id: 'asc' }],
  },
} satisfies Prisma.ProductSelect
type Detail = Prisma.ProductGetPayload<{ select: typeof productSelect }>
export function mapDetail(p: Detail) {
  const variants = p.variants.map((v) => ({
    id: v.id,
    color: v.color,
    size: { name: v.size.name, code: v.size.code },
    available: (v.inventory?.quantity ?? 0) > 0,
  }))
  const colors = [
    ...new Map(variants.map((v) => [v.color.slug, v.color])).values(),
  ]
  const sizes = [
    ...new Map(variants.map((v) => [v.size.code, v.size])).values(),
  ]
  return {
    name: p.name,
    slug: p.slug,
    description: p.description,
    price: p.price,
    currency: 'PHP',
    category: p.category,
    productType: p.productType,
    materials: p.materials,
    careInstructions: p.careInstructions,
    images: p.images.map((i) => ({
      path: i.path,
      alt: i.alt,
      color: i.color?.slug ?? null,
    })),
    colors,
    sizes,
    variants,
    available: variants.some((v) => v.available),
  }
}
export async function listProducts(db: PrismaClient, q: ListingQuery) {
  const variant: Prisma.ProductVariantWhereInput = {
    active: true,
    ...(q.color ? { color: { slug: q.color } } : {}),
    ...(q.size ? { size: { code: q.size } } : {}),
    ...(q.inStock === true
      ? { inventory: { is: { quantity: { gt: 0 } } } }
      : {}),
    ...(q.inStock === false
      ? {
          OR: [
            { inventory: { is: null } },
            { inventory: { is: { quantity: 0 } } },
          ],
        }
      : {}),
  }
  const where: Prisma.ProductWhereInput = {
    ...visible(new Date()),
    ...(q.q
      ? {
          name: {
            contains: q.q.replace(/[\\%_]/g, '\\$&'),
            mode: 'insensitive',
          },
        }
      : {}),
    ...(q.category ? { category: { active: true, slug: q.category } } : {}),
    ...(q.type ? { productType: { slug: q.type } } : {}),
    ...(q.minPrice !== undefined || q.maxPrice !== undefined
      ? { price: { gte: q.minPrice, lte: q.maxPrice } }
      : {}),
    variants: { some: variant },
  }
  const orderBy: Prisma.ProductOrderByWithRelationInput[] = [
    {
      [q.sort === 'newest'
        ? 'publishedAt'
        : q.sort === 'name_asc'
          ? 'name'
          : 'price']:
        q.sort === 'newest' || q.sort === 'price_desc' ? 'desc' : 'asc',
    },
    { id: 'asc' },
  ]
  const [products, total] = await db.$transaction([
    db.product.findMany({
      where,
      orderBy,
      skip: (q.page - 1) * q.limit,
      take: q.limit,
      select: {
        name: true,
        slug: true,
        price: true,
        category: { select: { name: true, slug: true } },
        productType: { select: { name: true, slug: true } },
        variants: {
          where: { active: true, inventory: { is: { quantity: { gt: 0 } } } },
          select: { id: true },
          take: 1,
        },
        images: {
          select: { path: true, alt: true },
          orderBy: [{ displayOrder: 'asc' }, { id: 'asc' }],
          take: 1,
        },
      },
    }),
    db.product.count({ where }),
  ])
  return {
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
    pagination: {
      page: q.page,
      limit: q.limit,
      total,
      totalPages: Math.ceil(total / q.limit),
    },
  }
}
export async function detail(db: PrismaClient, slug: string) {
  const product = await db.product.findFirst({
    where: { ...visible(new Date()), slug },
    select: productSelect,
  })
  return product ? mapDetail(product) : null
}
export async function filters(db: PrismaClient) {
  const where = visible(new Date())
  const [categories, types, colors, sizes, range] = await Promise.all([
    db.category.findMany({
      where: { products: { some: where } },
      select: { name: true, slug: true },
      orderBy: [{ displayOrder: 'asc' }, { slug: 'asc' }],
    }),
    db.productType.findMany({
      where: { products: { some: where } },
      select: { name: true, slug: true },
      orderBy: { slug: 'asc' },
    }),
    db.color.findMany({
      where: { variants: { some: { active: true, product: where } } },
      select: { name: true, slug: true, hex: true },
      orderBy: { slug: 'asc' },
    }),
    db.size.findMany({
      where: { variants: { some: { active: true, product: where } } },
      select: { name: true, code: true },
      orderBy: [{ displayOrder: 'asc' }, { code: 'asc' }],
    }),
    db.product.aggregate({
      where,
      _min: { price: true },
      _max: { price: true },
    }),
  ])
  return {
    categories,
    types,
    colors,
    sizes,
    price: { min: range._min.price, max: range._max.price },
    currency: 'PHP',
  }
}
export async function categories(db: PrismaClient) {
  return db.category.findMany({
    where: { products: { some: visible(new Date()) } },
    select: { name: true, slug: true },
    orderBy: [{ displayOrder: 'asc' }, { slug: 'asc' }],
  })
}

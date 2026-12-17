import { Prisma } from '@prisma/client'
import type { ListQuery } from './validation.js'
import { ProductError } from './errors.js'
type Tx = Prisma.TransactionClient
export const detailInclude = {
  category: true,
  productType: true,
  variants: {
    include: {
      color: true,
      size: true,
      inventory: { select: { quantity: true } },
    },
    orderBy: { id: 'asc' as const },
  },
  images: {
    orderBy: [{ displayOrder: 'asc' as const }, { id: 'asc' as const }],
  },
} satisfies Prisma.ProductInclude
export async function checked(
  tx: Tx,
  id: string,
  expected: number,
  newCategory?: string,
) {
  const first = await tx.product.findUnique({
    where: { id },
    select: { categoryId: true },
  })
  if (!first) throw new ProductError(404, 'Product not found')
  const categories = [
    ...new Set([first.categoryId, ...(newCategory ? [newCategory] : [])]),
  ].sort()
  await tx.$queryRaw`SELECT id FROM "Category" WHERE id IN (${Prisma.join(categories)}) ORDER BY id FOR UPDATE`
  await tx.$queryRaw`SELECT id FROM "Product" WHERE id = ${id} FOR UPDATE`
  const product = await tx.product.findUnique({
    where: { id },
    include: detailInclude,
  })
  if (!product) throw new ProductError(404, 'Product not found')
  if (product.version !== expected || product.categoryId !== first.categoryId)
    throw new ProductError(409, 'Product changed. Refresh and retry.')
  return product
}

export async function listProducts(tx: Tx, q: ListQuery) {
  const where: Prisma.ProductWhereInput = {
    ...(q.q
      ? {
          name: {
            contains: q.q.replace(/[\\%_]/g, '\\$&'),
            mode: 'insensitive',
          },
        }
      : {}),
    ...(q.category ? { categoryId: q.category } : {}),
    ...(q.status ? { status: q.status } : {}),
  }
  const orderBy: Prisma.ProductOrderByWithRelationInput[] = [
    {
      [q.sort === 'newest'
        ? 'createdAt'
        : q.sort === 'name_asc'
          ? 'name'
          : 'price']:
        q.sort === 'newest' || q.sort === 'price_desc' ? 'desc' : 'asc',
    },
    { id: 'asc' },
  ]
  const data = await tx.product.findMany({
    where,
    orderBy,
    skip: (q.page - 1) * q.limit,
    take: q.limit,
    select: {
      id: true,
      name: true,
      slug: true,
      price: true,
      status: true,
      version: true,
      category: { select: { id: true, name: true } },
      _count: { select: { variants: true } },
      images: {
        orderBy: [{ displayOrder: 'asc' }, { id: 'asc' }],
        take: 1,
        select: { path: true, alt: true },
      },
    },
  })
  const total = await tx.product.count({ where })
  return {
    data,
    pagination: {
      page: q.page,
      limit: q.limit,
      total,
      totalPages: Math.ceil(total / q.limit),
    },
  }
}

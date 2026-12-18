import { createHash } from 'node:crypto'
import { Prisma, type PrismaClient } from '@prisma/client'
import { withAdminSnapshot } from '../authorization.js'
import { write, ProductError } from '../products/service.js'
import type { Adjustment, ListQuery } from './validation.js'

type Session = { id: string; customerId: string }
const include = {
  variant: {
    include: {
      product: {
        include: {
          category: true,
          images: {
            orderBy: [{ displayOrder: 'asc' }, { id: 'asc' }],
            take: 1,
            select: { path: true, alt: true },
          },
        },
      },
      color: true,
      size: true,
    },
  },
} satisfies Prisma.InventoryInclude
const eligible = {
  variant: { active: true, product: { status: 'ACTIVE' as const } },
}
const pagination = (page: number, limit: number, total: number) => ({
  page,
  limit,
  total,
  totalPages: Math.ceil(total / limit),
})
export async function list(db: PrismaClient, session: Session, q: ListQuery) {
  return withAdminSnapshot(db, session, async (tx) => {
    const where: Prisma.InventoryWhereInput = {
      ...(q.stock === 'low'
        ? { quantity: { gte: 1, lte: 5 } }
        : q.stock === 'out'
          ? { quantity: 0 }
          : q.stock === 'in'
            ? { quantity: { gt: 5 } }
            : {}),
      variant: {
        ...(q.category ? { product: { categoryId: q.category } } : {}),
        ...(q.search
          ? {
              OR: [
                {
                  sku: {
                    contains: q.search.replace(/[\\%_]/g, '\\$&'),
                    mode: 'insensitive',
                  },
                },
                {
                  product: {
                    name: {
                      contains: q.search.replace(/[\\%_]/g, '\\$&'),
                      mode: 'insensitive',
                    },
                  },
                },
              ],
            }
          : {}),
      },
    }
    const orderBy: Prisma.InventoryOrderByWithRelationInput[] =
      q.sort === 'quantity'
        ? [{ quantity: q.direction }]
        : q.sort === 'sku'
          ? [{ variant: { sku: q.direction } }]
          : [{ variant: { product: { name: q.direction } } }]
    orderBy.push({ variantId: 'asc' })
    const data = await tx.inventory.findMany({
      where,
      include,
      orderBy,
      skip: (q.page - 1) * q.limit,
      take: q.limit,
    })
    const total = await tx.inventory.count({ where })
    const low = await tx.inventory.count({
      where: { ...eligible, quantity: { gte: 1, lte: 5 } },
    })
    const out = await tx.inventory.count({
      where: { ...eligible, quantity: 0 },
    })
    const inStock = await tx.inventory.count({
      where: { ...eligible, quantity: { gt: 5 } },
    })
    return {
      data,
      pagination: pagination(q.page, q.limit, total),
      summary: { low, out, inStock },
    }
  })
}
export async function detail(
  db: PrismaClient,
  session: Session,
  variantId: string,
  page: number,
  limit: number,
) {
  return withAdminSnapshot(db, session, async (tx) => {
    const data = await tx.inventory.findUnique({
      where: { variantId },
      include,
    })
    if (!data) return { data: null }
    // Legacy changes have unknown versions but necessarily follow opening
    // version 1 and precede all changes written after this migration.
    const ids = await tx.$queryRaw<
      Array<{ id: string }>
    >`SELECT id FROM "InventoryMovement" WHERE "inventoryId" = ${data.id} ORDER BY COALESCE("resultingVersion", 2) DESC, "createdAt" DESC, id DESC OFFSET ${(page - 1) * limit} LIMIT ${limit}`
    const rows = await tx.inventoryMovement.findMany({
      where: { id: { in: ids.map((row) => row.id) } },
    })
    const byId = new Map(rows.map((row) => [row.id, row]))
    const movements = ids.map((row) => byId.get(row.id)!)
    const total = await tx.inventoryMovement.count({
      where: { inventoryId: data.id },
    })
    return { data, movements, pagination: pagination(page, limit, total) }
  })
}
export async function adjust(
  db: PrismaClient,
  session: Session,
  variantId: string,
  input: Adjustment,
) {
  const hash = createHash('sha256')
    .update(
      JSON.stringify({
        variantId,
        version: input.version,
        adjustment: input.adjustment,
        reason: input.reason,
        notes: input.notes ?? null,
      }),
    )
    .digest('hex')
  return write(db, session, async (tx) => {
    const existing = await tx.inventoryMovement.findUnique({
      where: {
        actorId_idempotencyKey: {
          actorId: session.customerId,
          idempotencyKey: input.idempotencyKey,
        },
      },
    })
    if (existing) {
      if (existing.requestHash !== hash)
        throw new ProductError(
          409,
          'Idempotency key already used for a different adjustment.',
        )
      const inventory = await tx.inventory.findUniqueOrThrow({
        where: { id: existing.inventoryId },
      })
      return { inventory, movement: existing, replayed: true }
    }
    await tx.$queryRaw`SELECT c.id FROM "Category" c JOIN "Product" p ON p."categoryId" = c.id JOIN "ProductVariant" v ON v."productId" = p.id WHERE v.id = ${variantId} FOR UPDATE OF c`
    await tx.$queryRaw`SELECT p.id FROM "Product" p JOIN "ProductVariant" v ON v."productId" = p.id WHERE v.id = ${variantId} FOR UPDATE OF p`
    await tx.$queryRaw`SELECT id FROM "ProductVariant" WHERE id = ${variantId} FOR UPDATE`
    await tx.$queryRaw`SELECT id FROM "Inventory" WHERE "variantId" = ${variantId} FOR UPDATE`
    const before = await tx.inventory.findUnique({ where: { variantId } })
    if (!before) throw new ProductError(404, 'Inventory not found.')
    if (before.version !== input.version)
      throw new ProductError(409, 'Inventory changed. Refresh and retry.')
    const quantity = before.quantity + input.adjustment
    if (quantity < 0 || quantity > 2147483647)
      throw new ProductError(
        400,
        'Adjustment would produce an invalid quantity.',
      )
    const inventory = await tx.inventory.update({
      where: { id: before.id },
      data: { quantity },
    })
    const movement = await tx.inventoryMovement.create({
      data: {
        inventoryId: before.id,
        quantityBefore: before.quantity,
        adjustment: input.adjustment,
        quantityAfter: quantity,
        resultingVersion: inventory.version,
        reason: input.reason,
        notes: input.notes || null,
        actorKind: 'ADMIN',
        actorId: session.customerId,
        idempotencyKey: input.idempotencyKey,
        requestHash: hash,
      },
    })
    await tx.adminActivity.create({
      data: {
        actorKind: 'ADMIN',
        actorId: session.customerId,
        action: 'INVENTORY_ADJUSTED',
        resourceType: 'VARIANT',
        resourceId: variantId,
        summary: { adjustment: input.adjustment },
      },
    })
    return { inventory, movement, replayed: false }
  })
}

import { createHash } from 'node:crypto'
import { Prisma, type PrismaClient } from '@prisma/client'
import { withAdminSnapshot } from '../authorization.js'
import { write, ProductError } from '../products/service.js'
import { dashboardRange } from '../dashboard.js'
import type { ListQuery, Transition } from './validation.js'
import { canTransition } from './policy.js'

type Session = { id: string; customerId: string }
const summary = {
  id: true,
  reference: true,
  fullName: true,
  status: true,
  total: true,
  createdAt: true,
  version: true,
} satisfies Prisma.OrderSelect
const detailSelect = {
  ...summary,
  email: true,
  mobile: true,
  street: true,
  barangay: true,
  city: true,
  region: true,
  postalCode: true,
  subtotal: true,
  discountAmount: true,
  shipping: true,
  discountCode: true,
  paymentStatus: true,
  items: {
    orderBy: [{ variantId: 'asc' }, { id: 'asc' }],
    select: {
      variantId: true,
      productName: true,
      productSlug: true,
      sku: true,
      color: true,
      size: true,
      imagePath: true,
      imageAlt: true,
      quantity: true,
      unitPrice: true,
      lineTotal: true,
    },
  },
  history: {
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: { status: true, createdAt: true, actorId: true, reason: true },
  },
} satisfies Prisma.OrderSelect
export async function list(db: PrismaClient, session: Session, q: ListQuery) {
  const range = q.from && q.to ? dashboardRange(q.from, q.to) : null
  return withAdminSnapshot(db, session, async (tx) => {
    const search = q.search?.replace(/[\\%_]/g, '\\$&')
    const where: Prisma.OrderWhereInput = {
      ...(q.status ? { status: q.status } : {}),
      ...(range ? { createdAt: { gte: range.start, lt: range.end } } : {}),
      ...(search
        ? {
            OR: [
              { reference: { contains: search, mode: 'insensitive' } },
              { fullName: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    }
    const data = await tx.order.findMany({
      where,
      select: summary,
      orderBy: [{ [q.sort]: q.direction }, { id: 'asc' }],
      skip: (q.page - 1) * q.limit,
      take: q.limit,
    })
    const total = await tx.order.count({ where })
    return {
      data,
      pagination: {
        page: q.page,
        limit: q.limit,
        total,
        totalPages: Math.ceil(total / q.limit),
      },
    }
  })
}
export async function detail(
  db: PrismaClient,
  session: Session,
  reference: string,
) {
  return withAdminSnapshot(db, session, async (tx) => ({
    data: await tx.order.findUnique({
      where: { reference },
      select: detailSelect,
    }),
  }))
}
export async function transition(
  db: PrismaClient,
  session: Session,
  reference: string,
  input: Transition,
) {
  const hash = createHash('sha256')
    .update(
      JSON.stringify({
        reference,
        version: input.version,
        status: input.status,
        reason: input.reason ?? null,
      }),
    )
    .digest('hex')
  return write(db, session, async (tx) => {
    const existing = await tx.orderAdminTransition.findUnique({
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
          'Idempotency key already used for a different transition.',
        )
      return {
        reference,
        status: existing.status,
        version: existing.version,
        replayed: true,
      }
    }
    await tx.$queryRaw`SELECT id FROM "Order" WHERE reference = ${reference} FOR UPDATE`
    const order = await tx.order.findUnique({
      where: { reference },
      include: { items: true },
    })
    if (!order) throw new ProductError(404, 'Order not found.')
    if (order.version !== input.version)
      throw new ProductError(409, 'Order changed. Refresh and retry.')
    if (!canTransition(order.status, input.status))
      throw new ProductError(409, 'Invalid order status transition.')
    if (input.status === 'CANCELLED') {
      const quantities = new Map<string, number>()
      for (const item of order.items)
        quantities.set(
          item.variantId,
          (quantities.get(item.variantId) ?? 0) + item.quantity,
        )
      const ids = [...quantities.keys()].sort()
      if (
        !ids.length ||
        [...quantities.values()].some(
          (q) => !Number.isSafeInteger(q) || q <= 0 || q > 2147483647,
        )
      )
        throw new ProductError(409, 'Order inventory cannot be restored.')
      await tx.$queryRaw`SELECT c.id FROM "Category" c JOIN "Product" p ON p."categoryId"=c.id JOIN "ProductVariant" v ON v."productId"=p.id WHERE v.id IN (${Prisma.join(ids)}) ORDER BY c.id FOR UPDATE OF c`
      await tx.$queryRaw`SELECT p.id FROM "Product" p JOIN "ProductVariant" v ON v."productId"=p.id WHERE v.id IN (${Prisma.join(ids)}) ORDER BY p.id FOR UPDATE OF p`
      await tx.$queryRaw`SELECT id FROM "ProductVariant" WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`
      await tx.$queryRaw`SELECT id FROM "Inventory" WHERE "variantId" IN (${Prisma.join(ids)}) ORDER BY "variantId" FOR UPDATE`
      const inventories = await tx.inventory.findMany({
        where: { variantId: { in: ids } },
        orderBy: { variantId: 'asc' },
      })
      if (
        inventories.length !== ids.length ||
        inventories.some(
          (i) => i.quantity + quantities.get(i.variantId)! > 2147483647,
        )
      )
        throw new ProductError(409, 'Order inventory cannot be restored.')
      for (const before of inventories) {
        const delta = quantities.get(before.variantId)!
        const after = await tx.inventory.update({
          where: { id: before.id },
          data: { quantity: { increment: delta } },
        })
        await tx.inventoryMovement.create({
          data: {
            inventoryId: before.id,
            quantityBefore: before.quantity,
            adjustment: delta,
            quantityAfter: after.quantity,
            resultingVersion: after.version,
            reason: 'ORDER_CANCELLATION',
            actorKind: 'ADMIN',
            actorId: session.customerId,
            reference: order.reference,
          },
        })
      }
    }
    const updated = await tx.order.update({
      where: { id: order.id },
      data: { status: input.status },
    })
    await tx.orderStatusHistory.create({
      data: {
        orderId: order.id,
        status: input.status,
        actorId: session.customerId,
        reason: input.status === 'CANCELLED' ? input.reason : null,
      },
    })
    await tx.orderAdminTransition.create({
      data: {
        orderId: order.id,
        actorId: session.customerId,
        idempotencyKey: input.idempotencyKey,
        requestHash: hash,
        status: updated.status,
        version: updated.version,
      },
    })
    await tx.adminActivity.create({
      data: {
        actorKind: 'ADMIN',
        actorId: session.customerId,
        action: 'ORDER_STATUS_CHANGED',
        resourceType: 'ORDER',
        resourceId: order.id,
        summary: { previousStatus: order.status, newStatus: updated.status },
      },
    })
    return {
      reference,
      status: updated.status,
      version: updated.version,
      replayed: false,
    }
  })
}

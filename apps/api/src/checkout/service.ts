import { createHmac, randomBytes } from 'node:crypto'
import { Prisma, type PrismaClient } from '@prisma/client'
import { digest } from '../auth/security.js'
import { calculateTotals } from './pricing.js'
import { eligibleDiscount } from './discount.js'
import type { z } from 'zod'
import type { deliveryAddressSchema } from './address.js'

type DB = Prisma.TransactionClient
export class CheckoutError extends Error {
  constructor(
    public status: number,
    message: string,
    public code: string,
  ) {
    super(message)
  }
}
const orderSelect = {
  reference: true,
  fullName: true,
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
  total: true,
  discountCode: true,
  paymentStatus: true,
  status: true,
  createdAt: true,
  items: {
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
    orderBy: { variantId: 'asc' as const },
  },
  history: {
    select: { status: true, createdAt: true },
    orderBy: { createdAt: 'asc' as const },
  },
} satisfies Prisma.OrderSelect

const orderSummarySelect = {
  reference: true,
  status: true,
  createdAt: true,
  total: true,
  items: {
    select: {
      variantId: true,
      imagePath: true,
      imageAlt: true,
      quantity: true,
    },
    orderBy: { variantId: 'asc' as const },
  },
} satisfies Prisma.OrderSelect

type Input = {
  key: string
  version: number
  quoteHash: string
  discountCode: string | null
  address: z.infer<typeof deliveryAddressSchema>
}
export async function quote(
  db: DB,
  customerId: string,
  discountCode: string | null,
  sessionSecret: string,
) {
  const customer = await db.customer.findUniqueOrThrow({
    where: { id: customerId },
    select: {
      shoppingVersion: true,
      cart: {
        orderBy: { variantId: 'asc' },
        include: {
          variant: {
            include: {
              color: true,
              size: true,
              inventory: true,
              product: {
                include: {
                  category: true,
                  images: {
                    orderBy: [{ displayOrder: 'asc' }, { id: 'asc' }],
                    take: 1,
                  },
                },
              },
            },
          },
        },
      },
    },
  })
  if (!customer.cart.length)
    throw new CheckoutError(409, 'Your bag is empty.', 'CART_EMPTY')
  const now = new Date()
  const items = customer.cart.map(({ variant: v, quantity }) => {
    const p = v.product
    if (
      !v.active ||
      p.status !== 'ACTIVE' ||
      !p.publishedAt ||
      p.publishedAt > now ||
      !p.category.active ||
      !v.inventory ||
      v.inventory.quantity < quantity ||
      quantity < 1 ||
      quantity > 20
    )
      throw new CheckoutError(
        409,
        'An item is unavailable or has insufficient stock. Review your bag.',
        'ITEM_UNAVAILABLE',
      )
    return {
      variantId: v.id,
      productName: p.name,
      productSlug: p.slug,
      sku: v.sku,
      color: v.color.name,
      size: v.size.name,
      imagePath: p.images[0]?.path ?? null,
      imageAlt: p.images[0]?.alt ?? null,
      quantity,
      unitPrice: p.price,
      lineTotal: p.price * quantity,
    }
  })
  let discountId: string | null = null
  let percent = 0
  if (discountCode) {
    const discount = await db.discount.findUnique({
      where: { code: discountCode },
    })
    const redeemed = discount
      ? await db.discountRedemption.findUnique({
          where: {
            discountId_customerId: { discountId: discount.id, customerId },
          },
        })
      : null
    const eligible = eligibleDiscount(discount, now, !!redeemed)
    if (eligible === null)
      throw new CheckoutError(
        409,
        'This discount is invalid or unavailable.',
        'DISCOUNT_UNAVAILABLE',
      )
    discountId = discount!.id
    percent = eligible
  }
  const totals = calculateTotals(
    items.reduce((n, x) => n + x.lineTotal, 0),
    percent,
  )
  if (totals.subtotal > 2_147_483_647 || totals.total > 2_147_483_647)
    throw new CheckoutError(
      409,
      'Your bag total exceeds the supported limit.',
      'TOTAL_LIMIT',
    )
  const content = {
    version: customer.shoppingVersion,
    items,
    discountCode,
    ...totals,
    currency: 'PHP' as const,
  }
  const stock = customer.cart.map(({ variant }) => ({
    variantId: variant.id,
    quantity: variant.inventory?.quantity ?? 0,
  }))
  return {
    ...content,
    quoteHash: createHmac('sha256', sessionSecret)
      .update(JSON.stringify({ content, stock }))
      .digest('hex'),
    discountId,
  }
}
export async function placeOrder(
  db: PrismaClient,
  session: { id: string; customerId: string },
  input: Input,
) {
  const requestHash = digest(
    JSON.stringify({
      version: input.version,
      quoteHash: input.quoteHash,
      discountCode: input.discountCode,
      address: input.address,
    }),
  )
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${session.customerId} FOR UPDATE`
    await tx.$queryRaw`SELECT id FROM "CustomerSession" WHERE id = ${session.id} FOR UPDATE`
    const now = new Date()
    const current = await tx.customerSession.findFirst({
      where: {
        id: session.id,
        customerId: session.customerId,
        expiresAt: { gt: now },
        idleExpiresAt: { gt: now },
      },
      include: { customer: true },
    })
    if (!current || !current.customer.verifiedAt)
      throw new CheckoutError(401, 'Please sign in.', 'AUTH_REQUIRED')
    const existing = await tx.order.findUnique({
      where: {
        customerId_idempotencyKey: {
          customerId: session.customerId,
          idempotencyKey: input.key,
        },
      },
      select: { requestHash: true, ...orderSelect },
    })
    if (existing) {
      if (existing.requestHash !== requestHash)
        throw new CheckoutError(
          409,
          'This submission key belongs to another order request.',
          'ORDER_KEY_CONFLICT',
        )
      const { requestHash: _, ...order } = existing
      void _
      return order
    }
    if (
      await tx.checkoutAbandonment.findUnique({
        where: {
          customerId_key: { customerId: session.customerId, key: input.key },
        },
      })
    )
      throw new CheckoutError(
        409,
        'This order attempt was abandoned.',
        'ORDER_ABANDONED',
      )
    if (input.discountCode)
      await tx.$queryRaw`SELECT id FROM "Discount" WHERE code = ${input.discountCode} FOR UPDATE`
    // Lock catalog and inventory in a deterministic order; customer cart writers use the customer lock.
    await tx.$queryRaw`SELECT category.id FROM "Category" category JOIN "Product" p ON p."categoryId" = category.id JOIN "ProductVariant" v ON v."productId" = p.id JOIN "CustomerCartItem" c ON c."variantId" = v.id WHERE c."customerId" = ${session.customerId} ORDER BY category.id FOR UPDATE OF category`
    await tx.$queryRaw`SELECT p.id FROM "Product" p JOIN "ProductVariant" v ON v."productId" = p.id JOIN "CustomerCartItem" c ON c."variantId" = v.id WHERE c."customerId" = ${session.customerId} ORDER BY p.id FOR UPDATE OF p`
    await tx.$queryRaw`SELECT v.id FROM "ProductVariant" v JOIN "CustomerCartItem" c ON c."variantId" = v.id WHERE c."customerId" = ${session.customerId} ORDER BY v.id FOR UPDATE OF v`
    await tx.$queryRaw`SELECT i.id FROM "Inventory" i JOIN "CustomerCartItem" c ON c."variantId" = i."variantId" WHERE c."customerId" = ${session.customerId} ORDER BY i."variantId" FOR UPDATE OF i`
    const reviewed = await quote(
      tx,
      session.customerId,
      input.discountCode,
      current.tokenHash,
    )
    if (
      reviewed.version !== input.version ||
      reviewed.quoteHash !== input.quoteHash
    )
      throw new CheckoutError(
        409,
        'Your checkout changed. Review your order again.',
        'CHECKOUT_STALE',
      )
    for (const item of reviewed.items) {
      const updated = await tx.inventory.updateMany({
        where: { variantId: item.variantId, quantity: { gte: item.quantity } },
        data: { quantity: { decrement: item.quantity } },
      })
      if (updated.count !== 1)
        throw new CheckoutError(
          409,
          'An item has insufficient stock. Review your bag.',
          'ITEM_UNAVAILABLE',
        )
    }
    const order = await tx.order.create({
      data: {
        reference: `FL-${randomBytes(12).toString('hex').toUpperCase()}`,
        customerId: session.customerId,
        idempotencyKey: input.key,
        requestHash,
        ...input.address,
        email: current.customer.email,
        subtotal: reviewed.subtotal,
        discountAmount: reviewed.discountAmount,
        shipping: reviewed.shipping,
        total: reviewed.total,
        discountCode: reviewed.discountCode,
        items: { create: reviewed.items },
        history: { create: { status: 'CONFIRMED' } },
        ...(reviewed.discountId
          ? {
              redemption: {
                create: {
                  customerId: session.customerId,
                  discountId: reviewed.discountId,
                },
              },
            }
          : {}),
      },
      select: orderSelect,
    })
    for (const item of reviewed.items) {
      const inventory = await tx.inventory.findUniqueOrThrow({
        where: { variantId: item.variantId },
        select: { id: true, quantity: true, version: true },
      })
      await tx.inventoryMovement.create({
        data: {
          inventoryId: inventory.id,
          quantityBefore: inventory.quantity + item.quantity,
          adjustment: -item.quantity,
          quantityAfter: inventory.quantity,
          resultingVersion: inventory.version,
          reason: 'CHECKOUT',
          actorKind: 'CUSTOMER',
          actorId: session.customerId,
          reference: order.reference,
        },
      })
    }
    await tx.customerCartItem.deleteMany({
      where: {
        customerId: session.customerId,
        variantId: { in: reviewed.items.map((x) => x.variantId) },
      },
    })
    await tx.customer.update({
      where: { id: session.customerId },
      data: { shoppingVersion: { increment: 1 } },
    })
    return order
  })
}
export async function orderHistory(
  db: PrismaClient,
  customerId: string,
  page: number,
  limit: number,
) {
  const where = { customerId }
  const [data, total] = await Promise.all([
    db.order.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * limit,
      take: limit,
      select: orderSummarySelect,
    }),
    db.order.count({ where }),
  ])
  return {
    data,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  }
}
export async function orderDetail(
  db: PrismaClient,
  customerId: string,
  reference: string,
) {
  return db.order.findFirst({
    where: { customerId, reference },
    select: orderSelect,
  })
}
export async function recoverOrder(
  db: PrismaClient,
  customerId: string,
  key: string,
) {
  return db.order.findUnique({
    where: { customerId_idempotencyKey: { customerId, idempotencyKey: key } },
    select: { reference: true },
  })
}

export async function abandonOrder(
  db: PrismaClient,
  session: { id: string; customerId: string },
  key: string,
) {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${session.customerId} FOR UPDATE`
    await tx.$queryRaw`SELECT id FROM "CustomerSession" WHERE id = ${session.id} FOR UPDATE`
    const now = new Date()
    const current = await tx.customerSession.findFirst({
      where: {
        id: session.id,
        customerId: session.customerId,
        expiresAt: { gt: now },
        idleExpiresAt: { gt: now },
      },
    })
    if (!current)
      throw new CheckoutError(401, 'Please sign in.', 'AUTH_REQUIRED')
    const order = await tx.order.findUnique({
      where: {
        customerId_idempotencyKey: {
          customerId: session.customerId,
          idempotencyKey: key,
        },
      },
      select: { reference: true },
    })
    if (order)
      return { status: 'completed' as const, reference: order.reference }
    await tx.checkoutAbandonment.upsert({
      where: { customerId_key: { customerId: session.customerId, key } },
      create: { customerId: session.customerId, key },
      update: {},
    })
    return { status: 'abandoned' as const }
  })
}

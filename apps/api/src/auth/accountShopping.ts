import type { Request, Router } from 'express'
import type { Prisma, PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { digest } from './security.js'
import {
  guestShoppingSchema,
  combineShopping,
  canonicalGuest,
} from './reconciliation.js'
import { quoteCart } from '../shopping/router.js'

type Session = Prisma.CustomerSessionGetPayload<{ include: { customer: true } }>
export function registerAccountShopping(
  router: Router,
  db: PrismaClient,
  session: (req: Request) => Promise<Session | null>,
) {
  // Customer row locks serialize capacity checks and updates across sessions.
  async function lockedCustomer(
    tx: Prisma.TransactionClient,
    current: NonNullable<Awaited<ReturnType<typeof session>>>,
  ) {
    await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${current.customerId} FOR UPDATE`
    await tx.$queryRaw`SELECT id FROM "CustomerSession" WHERE id = ${current.id} FOR UPDATE`
    const now = new Date()
    return tx.customerSession.findFirst({
      where: {
        id: current.id,
        customerId: current.customerId,
        expiresAt: { gt: now },
        idleExpiresAt: { gt: now },
      },
      select: { id: true },
    })
  }
  async function shoppingSnapshot(customerId: string) {
    const customer = await db.customer.findUniqueOrThrow({
      where: { id: customerId },
      select: {
        shoppingVersion: true,
        wishlist: {
          select: { product: { select: { slug: true } } },
          orderBy: { createdAt: 'asc' },
        },
        cart: {
          select: { variantId: true, quantity: true },
          orderBy: { createdAt: 'asc' },
        },
      },
    })
    return {
      version: customer.shoppingVersion,
      wishlist: customer.wishlist.map((x) => x.product.slug),
      cart: customer.cart,
    }
  }
  router.get('/shopping', async (req, res) => {
    const current = await session(req)
    if (!current) {
      res.status(401).json({ error: 'Please sign in.' })
      return
    }
    res.json(await shoppingSnapshot(current.customerId))
  })
  router.post('/shopping/wishlist', async (req, res) => {
    const current = await session(req)
    if (!current) {
      res.status(401).json({ error: 'Please sign in.' })
      return
    }
    const input = z
      .object({
        slug: z
          .string()
          .min(1)
          .max(80)
          .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
        action: z.enum(['add', 'remove']),
      })
      .strict()
      .safeParse(req.body)
    if (!input.success) {
      res.status(400).json({ error: 'Invalid input' })
      return
    }
    const outcome = await db.$transaction(async (tx) => {
      if (!(await lockedCustomer(tx, current))) return 'session'
      const product = await tx.product.findUnique({
        where: { slug: input.data.slug },
        select: {
          id: true,
          status: true,
          publishedAt: true,
          category: { select: { active: true } },
          variants: { where: { active: true }, take: 1, select: { id: true } },
        },
      })
      if (!product) return input.data.action === 'remove' ? 'ok' : 'unavailable'
      if (
        input.data.action === 'add' &&
        (product.status !== 'ACTIVE' ||
          !product.publishedAt ||
          product.publishedAt > new Date() ||
          !product.category.active ||
          !product.variants.length)
      )
        return 'unavailable'
      const where = {
        customerId_productId: {
          customerId: current.customerId,
          productId: product.id,
        },
      }
      const existing = await tx.customerWishlist.findUnique({ where })
      if (input.data.action === 'add' && !existing) {
        if (
          (await tx.customerWishlist.count({
            where: { customerId: current.customerId },
          })) >= 100
        )
          return 'limit'
        await tx.customerWishlist.create({
          data: { customerId: current.customerId, productId: product.id },
        })
        await tx.customer.update({
          where: { id: current.customerId },
          data: { shoppingVersion: { increment: 1 } },
        })
      }
      if (input.data.action === 'remove' && existing) {
        await tx.customerWishlist.delete({ where })
        await tx.customer.update({
          where: { id: current.customerId },
          data: { shoppingVersion: { increment: 1 } },
        })
      }
      return 'ok'
    })
    if (outcome === 'session') {
      res.status(401).json({ error: 'Please sign in.' })
      return
    }
    if (outcome !== 'ok') {
      res.status(409).json({
        error:
          outcome === 'limit'
            ? 'Wishlist limit reached.'
            : 'This item is unavailable.',
      })
      return
    }
    res.json(await shoppingSnapshot(current.customerId))
  })
  router.post('/shopping/cart', async (req, res) => {
    const current = await session(req)
    if (!current) {
      res.status(401).json({ error: 'Please sign in.' })
      return
    }
    const input = z
      .object({
        variantId: z
          .string()
          .min(1)
          .max(80)
          .regex(/^[a-zA-Z0-9-]+$/),
        action: z.enum(['add', 'decrement', 'set', 'remove']),
        quantity: z.number().int().min(1).max(20).optional(),
      })
      .strict()
      .refine((x) =>
        x.action === 'set'
          ? x.quantity !== undefined
          : x.quantity === undefined,
      )
      .safeParse(req.body)
    if (!input.success) {
      res.status(400).json({ error: 'Invalid input' })
      return
    }
    const outcome = await db.$transaction(async (tx) => {
      if (!(await lockedCustomer(tx, current))) return 'session'
      const where = {
        customerId_variantId: {
          customerId: current.customerId,
          variantId: input.data.variantId,
        },
      }
      const existing = await tx.customerCartItem.findUnique({ where })
      if (input.data.action === 'remove') {
        if (existing) {
          await tx.customerCartItem.delete({ where })
          await tx.customer.update({
            where: { id: current.customerId },
            data: { shoppingVersion: { increment: 1 } },
          })
        }
        return 'ok'
      }
      if (
        (input.data.action === 'set' || input.data.action === 'decrement') &&
        !existing
      )
        return 'unavailable'
      if (input.data.action === 'decrement' && existing!.quantity <= 1)
        return 'limit'
      const quantity =
        input.data.action === 'add'
          ? (existing?.quantity ?? 0) + 1
          : input.data.action === 'decrement'
            ? existing!.quantity - 1
            : input.data.quantity!
      if (quantity > 20) return 'limit'
      if (
        !existing &&
        (await tx.customerCartItem.count({
          where: { customerId: current.customerId },
        })) >= 50
      )
        return 'limit'
      if (!existing || quantity > existing.quantity) {
        const variant = await tx.productVariant.findUnique({
          where: { id: input.data.variantId },
          select: {
            active: true,
            inventory: { select: { quantity: true } },
            product: {
              select: {
                status: true,
                publishedAt: true,
                category: { select: { active: true } },
              },
            },
          },
        })
        if (
          !variant?.active ||
          variant.product.status !== 'ACTIVE' ||
          !variant.product.publishedAt ||
          variant.product.publishedAt > new Date() ||
          !variant.product.category.active ||
          (variant.inventory?.quantity ?? 0) < quantity
        )
          return 'unavailable'
      }
      if (existing?.quantity === quantity) return 'ok'
      await tx.customerCartItem.upsert({
        where,
        create: {
          customerId: current.customerId,
          variantId: input.data.variantId,
          quantity,
        },
        update: { quantity },
      })
      await tx.customer.update({
        where: { id: current.customerId },
        data: { shoppingVersion: { increment: 1 } },
      })
      return 'ok'
    })
    if (outcome === 'session') {
      res.status(401).json({ error: 'Please sign in.' })
      return
    }
    if (outcome !== 'ok') {
      res.status(409).json({
        error:
          outcome === 'limit'
            ? 'Shopping bag limit reached.'
            : 'This selection is unavailable in the requested quantity.',
      })
      return
    }
    res.json(await shoppingSnapshot(current.customerId))
  })

  async function guestAvailable(
    dbClient: Prisma.TransactionClient | PrismaClient,
    guest: z.infer<typeof guestShoppingSchema>,
  ) {
    const where = {
      status: 'ACTIVE' as const,
      publishedAt: { lte: new Date() },
      category: { active: true },
      variants: { some: { active: true } },
    }
    const products = await dbClient.product.findMany({
      where: { ...where, slug: { in: guest.wishlist } },
      select: { id: true, slug: true },
    })
    const variants = await dbClient.productVariant.findMany({
      where: {
        id: { in: guest.cart.map((x) => x.variantId) },
        active: true,
        product: where,
      },
      select: { id: true },
    })
    return {
      products,
      valid:
        products.length === guest.wishlist.length &&
        variants.length === guest.cart.length,
    }
  }
  router.post('/shopping/import-status', async (req, res) => {
    const current = await session(req)
    if (!current) {
      res.status(401).json({ error: 'Please sign in.' })
      return
    }
    const input = z
      .object({
        guest: guestShoppingSchema,
        key: z.string().regex(/^[a-zA-Z0-9_-]{20,80}$/),
      })
      .strict()
      .safeParse(req.body)
    if (!input.success) {
      res.status(400).json({ error: 'Invalid input' })
      return
    }
    const record = await db.shoppingImport.findUnique({
      where: {
        customerId_key: { customerId: current.customerId, key: input.data.key },
      },
      select: { snapshotHash: true },
    })
    res.json({
      status: !record
        ? 'missing'
        : record.snapshotHash === digest(canonicalGuest(input.data.guest))
          ? 'completed'
          : 'conflict',
    })
  })
  router.post('/shopping/preview', async (req, res) => {
    const current = await session(req)
    if (!current) {
      res.status(401).json({ error: 'Please sign in.' })
      return
    }
    const input = guestShoppingSchema.safeParse(req.body)
    if (!input.success) {
      res.status(400).json({ error: 'Invalid input' })
      return
    }
    const account = await shoppingSnapshot(current.customerId)
    const combined = combineShopping(account, input.data)
    const available = await guestAvailable(db, input.data)
    if (!available.valid)
      combined.conflicts.push(
        'Some device items are no longer available. Remove them from the device list before combining.',
      )
    const quote = combined.conflicts.length
      ? null
      : await quoteCart(db, combined.cart)
    res.json({
      version: account.version,
      account,
      guest: input.data,
      combined,
      quote,
    })
  })
  router.post('/shopping/combine', async (req, res) => {
    const current = await session(req)
    if (!current) {
      res.status(401).json({ error: 'Please sign in.' })
      return
    }
    const input = z
      .object({
        guest: guestShoppingSchema,
        version: z.number().int().nonnegative(),
        key: z.string().regex(/^[a-zA-Z0-9_-]{20,80}$/),
      })
      .strict()
      .safeParse(req.body)
    if (!input.success) {
      res.status(400).json({ error: 'Invalid input' })
      return
    }
    const { guest, version, key } = input.data
    const snapshotHash = digest(canonicalGuest(guest))
    const outcome = await db.$transaction(async (tx) => {
      if (!(await lockedCustomer(tx, current))) return 'session'
      const existing = await tx.shoppingImport.findUnique({
        where: { customerId_key: { customerId: current.customerId, key } },
      })
      if (existing)
        return existing.snapshotHash === snapshotHash ? 'ok' : 'conflict'
      const customer = await tx.customer.findUniqueOrThrow({
        where: { id: current.customerId },
        select: {
          shoppingVersion: true,
          wishlist: { select: { product: { select: { slug: true } } } },
          cart: { select: { variantId: true, quantity: true } },
        },
      })
      if (customer.shoppingVersion !== version) return 'stale'
      const combined = combineShopping(
        {
          wishlist: customer.wishlist.map((x) => x.product.slug),
          cart: customer.cart,
        },
        guest,
      )
      if (combined.conflicts.length) return 'conflict'
      const valid = await guestAvailable(tx, guest)
      if (!valid.valid) return 'unavailable'
      await tx.customerWishlist.createMany({
        data: valid.products.map((p) => ({
          customerId: current.customerId,
          productId: p.id,
        })),
        skipDuplicates: true,
      })
      const quantities = new Map(
        customer.cart.map((item) => [item.variantId, item.quantity]),
      )
      for (const item of guest.cart)
        await tx.customerCartItem.upsert({
          where: {
            customerId_variantId: {
              customerId: current.customerId,
              variantId: item.variantId,
            },
          },
          create: {
            customerId: current.customerId,
            variantId: item.variantId,
            quantity: item.quantity,
          },
          update: {
            quantity: (quantities.get(item.variantId) || 0) + item.quantity,
          },
        })
      await tx.shoppingImport.create({
        data: { customerId: current.customerId, key, snapshotHash },
      })
      await tx.customer.update({
        where: { id: current.customerId },
        data: { shoppingVersion: { increment: 1 } },
      })
      return 'ok'
    })
    if (outcome === 'session') {
      res.status(401).json({ error: 'Please sign in.' })
      return
    }
    if (outcome !== 'ok') {
      res.status(409).json({
        error:
          outcome === 'stale'
            ? 'Your account bag changed. Review it again.'
            : outcome === 'unavailable'
              ? 'Some device items are no longer available.'
              : 'The combined shopping list exceeds a limit or cannot be confirmed.',
      })
      return
    }
    res.json(await shoppingSnapshot(current.customerId))
  })
}

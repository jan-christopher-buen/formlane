import type { Request, Router } from 'express'
import type { Prisma, PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { deliveryAddressSchema } from './address.js'
import { createLimiter, digest } from '../auth/security.js'
import {
  CheckoutError,
  orderDetail,
  orderHistory,
  placeOrder,
  quote,
  recoverOrder,
  abandonOrder,
} from './service.js'

type Session = Prisma.CustomerSessionGetPayload<{ include: { customer: true } }>
const discountCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9]{1,40}$/)
  .nullable()
const previewInput = z.object({ discountCode }).strict()
const orderInput = z
  .object({
    key: z.string().regex(/^[a-zA-Z0-9_-]{20,80}$/),
    version: z.number().int().nonnegative(),
    quoteHash: z.string().regex(/^[a-f0-9]{64}$/),
    discountCode,
    address: deliveryAddressSchema,
  })
  .strict()
const pageInput = z
  .object({
    page: z.coerce.number().int().min(1).max(10000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(10),
  })
  .strict()

export function registerCheckout(
  router: Router,
  db: PrismaClient,
  session: (req: Request) => Promise<Session | null>,
) {
  const limit = createLimiter(100, 15 * 60 * 1000)
  router.post('/checkout/preview', async (req, res) => {
    const current = await session(req)
    if (!current || !current.customer.verifiedAt) {
      res.status(401).json({ error: 'Please sign in.' })
      return
    }
    if (!limit(digest(current.customerId))) {
      res
        .status(429)
        .json({ error: 'Too many attempts. Please try again later.' })
      return
    }
    const parsed = previewInput.safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid input' })
      return
    }
    try {
      const { discountId: _discountId, ...result } = await quote(
        db,
        current.customerId,
        parsed.data.discountCode,
        current.tokenHash,
      )
      void _discountId
      res.json(result)
    } catch (e) {
      if (e instanceof CheckoutError) {
        res.status(e.status).json({ error: e.message, code: e.code })
        return
      }
      throw e
    }
  })
  router.post('/checkout/orders', async (req, res) => {
    const current = await session(req)
    if (!current || !current.customer.verifiedAt) {
      res.status(401).json({ error: 'Please sign in.' })
      return
    }
    if (!limit(digest(current.customerId))) {
      res
        .status(429)
        .json({ error: 'Too many attempts. Please try again later.' })
      return
    }
    const parsed = orderInput.safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid input' })
      return
    }
    try {
      res.json(await placeOrder(db, current, parsed.data))
    } catch (e) {
      if (e instanceof CheckoutError) {
        res.status(e.status).json({ error: e.message, code: e.code })
        return
      }
      throw e
    }
  })
  router.post('/checkout/recovery', async (req, res) => {
    const current = await session(req)
    if (!current || !current.customer.verifiedAt) {
      res.status(401).json({ error: 'Please sign in.' })
      return
    }
    const parsed = z
      .object({ key: z.string().regex(/^[a-zA-Z0-9_-]{20,80}$/) })
      .strict()
      .safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid input' })
      return
    }
    const order = await recoverOrder(db, current.customerId, parsed.data.key)
    res.json(
      order
        ? { status: 'completed', reference: order.reference }
        : { status: 'missing' },
    )
  })
  router.post('/checkout/abandon', async (req, res) => {
    const current = await session(req)
    if (!current || !current.customer.verifiedAt) {
      res.status(401).json({ error: 'Please sign in.' })
      return
    }
    if (!limit(digest(current.customerId))) {
      res
        .status(429)
        .json({ error: 'Too many attempts. Please try again later.' })
      return
    }
    const parsed = z
      .object({ key: z.string().regex(/^[a-zA-Z0-9_-]{20,80}$/) })
      .strict()
      .safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid input' })
      return
    }
    try {
      res.json(await abandonOrder(db, current, parsed.data.key))
    } catch (e) {
      if (e instanceof CheckoutError) {
        res.status(e.status).json({ error: e.message, code: e.code })
        return
      }
      throw e
    }
  })
  router.get('/orders', async (req, res) => {
    const current = await session(req)
    if (!current || !current.customer.verifiedAt) {
      res.status(401).json({ error: 'Please sign in.' })
      return
    }
    const parsed = pageInput.safeParse(req.query)
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid input' })
      return
    }
    res.json(
      await orderHistory(
        db,
        current.customerId,
        parsed.data.page,
        parsed.data.limit,
      ),
    )
  })
  router.get('/orders/:reference', async (req, res) => {
    const current = await session(req)
    if (!current || !current.customer.verifiedAt) {
      res.status(401).json({ error: 'Please sign in.' })
      return
    }
    if (!/^FL-[A-F0-9]{24}$/.test(req.params.reference)) {
      res.status(404).json({ error: 'Not found' })
      return
    }
    const order = await orderDetail(
      db,
      current.customerId,
      req.params.reference,
    )
    if (!order) {
      res.status(404).json({ error: 'Not found' })
      return
    }
    res.json(order)
  })
}

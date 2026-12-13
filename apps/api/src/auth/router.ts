import { Router, type Request, type Response } from 'express'
import { Prisma, type PrismaClient } from '@prisma/client'
import { z } from 'zod'
import {
  createLimiter,
  digest,
  emailSchema,
  equalSecret,
  hashPassword,
  nameSchema,
  opaqueToken,
  passwordSchema,
  verifyPassword,
} from './security.js'
import { createLocalMailer, makeMessage, type Mailer } from './mail.js'
import {
  guestShoppingSchema,
  combineShopping,
  canonicalGuest,
} from './reconciliation.js'
import { quoteCart } from '../shopping/router.js'

const credentials = z
  .object({ email: emailSchema, password: z.string().max(1024) })
  .strict()
const registration = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    firstName: nameSchema,
  })
  .strict()
const emailOnly = z.object({ email: emailSchema }).strict()
const tokenAndPassword = z
  .object({
    token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    password: passwordSchema,
  })
  .strict()
const sessionCookie = 'formlane_session',
  csrfCookie = 'formlane_csrf'
const hour = 60 * 60 * 1000,
  idle = 24 * hour,
  absolute = 30 * 24 * hour
const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict' as const,
  path: '/',
}
function getCookie(req: Request, name: string) {
  const raw = (req.headers.cookie || '')
    .split(';')
    .map((x) => x.trim())
    .find((x) => x.startsWith(name + '='))
  if (!raw) return ''
  try {
    return decodeURIComponent(raw.slice(name.length + 1))
  } catch {
    return ''
  }
}
function publicCustomer(customer: {
  id: string
  firstName: string
  email: string
}) {
  return {
    id: customer.id,
    firstName: customer.firstName,
    email: customer.email,
  }
}
export type AuthOptions = { baseUrl?: string; mailer?: Mailer }
export function authRouter(db: PrismaClient, options: AuthOptions = {}) {
  const router = Router()
  const base = new URL(
    options.baseUrl || process.env.APP_BASE_URL || 'http://localhost:5173',
  )
  if (
    !['http:', 'https:'].includes(base.protocol) ||
    base.username ||
    base.password ||
    base.pathname !== '/' ||
    base.search ||
    base.hash ||
    (process.env.NODE_ENV === 'production' && base.protocol !== 'https:')
  )
    throw new Error('Invalid APP_BASE_URL')
  const mailer = options.mailer || createLocalMailer()
  const clientLimit = createLimiter(40, 15 * 60 * 1000)
  const accountLimit = createLimiter(8, 15 * 60 * 1000)
  const generic = {
    message: 'If the address is eligible, instructions will be sent.',
  }
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    next()
  })
  let nextCleanup = 0
  router.get('/csrf', (req, res) => {
    if (Date.now() >= nextCleanup) {
      nextCleanup = Date.now() + hour
      const now = new Date()
      void Promise.all([
        db.pendingRegistration.deleteMany({
          where: { expiresAt: { lte: now } },
        }),
        db.customerToken.deleteMany({ where: { expiresAt: { lte: now } } }),
        db.customerSession.deleteMany({
          where: {
            OR: [{ expiresAt: { lte: now } }, { idleExpiresAt: { lte: now } }],
          },
        }),
      ]).catch(() => {
        nextCleanup = 0
      })
    }
    let csrf = getCookie(req, csrfCookie)
    if (!/^[\w-]{43}$/.test(csrf)) {
      csrf = opaqueToken()
      res.cookie(csrfCookie, csrf, { ...cookieOptions, maxAge: 24 * hour })
    }
    res.json({ csrfToken: csrf })
  })
  router.use((req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') return next()
    const csrf = getCookie(req, csrfCookie)
    const header = req.get('x-csrf-token') || ''
    if (
      req.get('origin') !== base.origin ||
      !/^[\w-]{43}$/.test(csrf) ||
      !equalSecret(csrf, header)
    ) {
      res.status(403).json({ error: 'Request could not be verified' })
      return
    }
    next()
  })
  function limited(req: Request, res: Response, email?: string) {
    const okClient = clientLimit(digest(req.ip || 'unknown'))
    const okAccount = email ? accountLimit(digest(email)) : true
    if (!okClient || !okAccount) {
      res
        .status(429)
        .json({ error: 'Too many attempts. Please try again later.' })
      return true
    }
    return false
  }
  async function session(req: Request) {
    const token = getCookie(req, sessionCookie)
    if (!/^[\w-]{43}$/.test(token)) return null
    const now = new Date()
    const record = await db.customerSession.findUnique({
      where: { tokenHash: digest(token) },
      include: { customer: true },
    })
    if (
      !record ||
      (req.get('x-formlane-account') &&
        req.get('x-formlane-account') !== record.customerId) ||
      record.expiresAt <= now ||
      record.idleExpiresAt <= now
    )
      return null
    const updated = await db.customerSession.updateMany({
      where: {
        id: record.id,
        expiresAt: { gt: now },
        idleExpiresAt: { gt: now },
      },
      data: {
        lastSeenAt: now,
        idleExpiresAt: new Date(
          Math.min(now.getTime() + idle, record.expiresAt.getTime()),
        ),
      },
    })
    return updated.count === 1 ? record : null
  }
  async function deliver(
    to: string,
    kind: 'verify-email' | 'reset-password',
    token: string,
  ) {
    try {
      await mailer.send({ to, ...makeMessage(base.origin, kind, token) })
      return true
    } catch {
      return false
    }
  }
  router.post('/register', async (req, res) => {
    const input = registration.safeParse(req.body)
    if (!input.success) {
      res.status(400).json({ error: 'Check your name, email, and password.' })
      return
    }
    const { email, password, firstName } = input.data
    if (limited(req, res, email)) return
    const passwordHash = await hashPassword(password)
    if (
      !(await db.customer.findUnique({
        where: { email },
        select: { id: true },
      }))
    ) {
      const token = opaqueToken()
      const tokenHash = digest(token)
      await db.pendingRegistration.upsert({
        where: { email },
        create: {
          email,
          firstName,
          passwordHash,
          tokenHash,
          expiresAt: new Date(Date.now() + 24 * hour),
        },
        update: {
          firstName,
          passwordHash,
          tokenHash,
          expiresAt: new Date(Date.now() + 24 * hour),
        },
      })
      if (!(await deliver(email, 'verify-email', token)))
        await db.pendingRegistration.deleteMany({ where: { email, tokenHash } })
    }
    res.status(202).json(generic)
  })
  router.post('/resend-verification', async (req, res) => {
    const input = emailOnly.safeParse(req.body)
    if (!input.success) {
      res.status(400).json({ error: 'Enter a valid email address.' })
      return
    }
    const { email } = input.data
    if (limited(req, res, email)) return
    const pending = await db.pendingRegistration.findUnique({
      where: { email },
    })
    if (
      pending &&
      !(await db.customer.findUnique({
        where: { email },
        select: { id: true },
      }))
    ) {
      const token = opaqueToken(),
        tokenHash = digest(token)
      const rotated = await db.pendingRegistration.updateMany({
        where: { id: pending.id, tokenHash: pending.tokenHash },
        data: { tokenHash, expiresAt: new Date(Date.now() + 24 * hour) },
      })
      if (rotated.count === 1 && !(await deliver(email, 'verify-email', token)))
        await db.pendingRegistration.deleteMany({ where: { email, tokenHash } })
    }
    res.status(202).json(generic)
  })
  router.post('/verify-email', async (req, res) => {
    const input = tokenAndPassword.safeParse(req.body)
    if (!input.success) {
      res
        .status(400)
        .json({ error: 'Check your verification link and password.' })
      return
    }
    if (limited(req, res)) return
    const tokenHash = digest(input.data.token)
    const pending = await db.pendingRegistration.findUnique({
      where: { tokenHash },
    })
    if (
      !pending ||
      pending.expiresAt <= new Date() ||
      !(await verifyPassword(pending.passwordHash, input.data.password))
    ) {
      res
        .status(400)
        .json({ error: 'The link or password is invalid or expired.' })
      return
    }
    try {
      await db.$transaction(async (tx) => {
        const consumed = await tx.pendingRegistration.deleteMany({
          where: { id: pending.id, tokenHash, expiresAt: { gt: new Date() } },
        })
        if (consumed.count !== 1) throw new Error('expired')
        await tx.customer.create({
          data: {
            email: pending.email,
            firstName: pending.firstName,
            passwordHash: pending.passwordHash,
            verifiedAt: new Date(),
          },
        })
      })
      res.json({ message: 'Email verified. You can now sign in.' })
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code !== 'P2002'
      )
        throw error
      res
        .status(400)
        .json({ error: 'The link or password is invalid or expired.' })
    }
  })
  router.post('/login', async (req, res) => {
    const input = credentials.safeParse(req.body)
    if (!input.success) {
      res.status(400).json({ error: 'Check your email and password.' })
      return
    }
    const { email, password } = input.data
    if (limited(req, res, email)) return
    const customer = await db.customer.findUnique({ where: { email } })
    const valid = customer
      ? await verifyPassword(customer.passwordHash, password)
      : await verifyPassword(
          '$argon2id$v=19$m=19456,t=2,p=1$EkLvO9SAOQbqyb/7sNHHEw$Z8TM7MLH0T8y8EPYUIGH9jIQgCFSeqMH+dTejtReX78',
          password,
        )
    if (!customer || !valid) {
      res.status(401).json({ error: 'Invalid email or password.' })
      return
    }
    const old = getCookie(req, sessionCookie),
      token = opaqueToken(),
      now = Date.now()
    const created = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${customer.id} FOR UPDATE`
      const latest = await tx.customer.findUnique({
        where: { id: customer.id },
        select: { passwordHash: true },
      })
      if (!latest || latest.passwordHash !== customer.passwordHash) return false
      if (old)
        await tx.customerSession.deleteMany({
          where: { tokenHash: digest(old) },
        })
      await tx.customerSession.create({
        data: {
          tokenHash: digest(token),
          csrfHash: digest(getCookie(req, csrfCookie)),
          customerId: customer.id,
          idleExpiresAt: new Date(now + idle),
          expiresAt: new Date(now + absolute),
        },
      })
      return true
    })
    if (!created) {
      res.status(401).json({ error: 'Invalid email or password.' })
      return
    }
    res.cookie(sessionCookie, token, { ...cookieOptions, maxAge: absolute })
    res.json({ customer: publicCustomer(customer) })
  })
  router.get('/session', async (req, res) => {
    const current = await session(req)
    res.json({ customer: current ? publicCustomer(current.customer) : null })
  })
  router.post('/logout', async (req, res) => {
    const token = getCookie(req, sessionCookie)
    const expected = req.get('x-formlane-account')
    if (token && expected) {
      const existing = await db.customerSession.findUnique({
        where: { tokenHash: digest(token) },
        select: { customerId: true },
      })
      if (existing && existing.customerId !== expected) {
        res.status(401).json({ error: 'Session changed. Please refresh.' })
        return
      }
    }
    if (token)
      await db.customerSession.deleteMany({
        where: { tokenHash: digest(token) },
      })
    res.clearCookie(sessionCookie, cookieOptions)
    res.json({ message: 'Signed out.' })
  })
  router.post('/forgot-password', async (req, res) => {
    const input = emailOnly.safeParse(req.body)
    if (!input.success) {
      res.status(400).json({ error: 'Enter a valid email address.' })
      return
    }
    const { email } = input.data
    if (limited(req, res, email)) return
    const customer = await db.customer.findUnique({
      where: { email },
      select: { id: true },
    })
    if (customer) {
      const token = opaqueToken(),
        tokenHash = digest(token)
      await db.$transaction([
        db.customerToken.deleteMany({
          where: { customerId: customer.id, purpose: 'PASSWORD_RESET' },
        }),
        db.customerToken.create({
          data: {
            customerId: customer.id,
            purpose: 'PASSWORD_RESET',
            tokenHash,
            expiresAt: new Date(Date.now() + hour),
          },
        }),
      ])
      if (!(await deliver(email, 'reset-password', token)))
        await db.customerToken.deleteMany({ where: { tokenHash } })
    }
    res.status(202).json(generic)
  })
  router.post('/reset-password', async (req, res) => {
    const input = tokenAndPassword.safeParse(req.body)
    if (!input.success) {
      res.status(400).json({ error: 'Check your reset link and password.' })
      return
    }
    if (limited(req, res)) return
    const tokenHash = digest(input.data.token),
      token = await db.customerToken.findUnique({ where: { tokenHash } })
    if (
      !token ||
      token.purpose !== 'PASSWORD_RESET' ||
      token.expiresAt <= new Date()
    ) {
      res.status(400).json({ error: 'The link is invalid or expired.' })
      return
    }
    const passwordHash = await hashPassword(input.data.password)
    try {
      await db.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${token.customerId} FOR UPDATE`
        const consumed = await tx.customerToken.deleteMany({
          where: { id: token.id, tokenHash, expiresAt: { gt: new Date() } },
        })
        if (consumed.count !== 1) throw new Error('expired')
        await tx.customer.update({
          where: { id: token.customerId },
          data: { passwordHash },
        })
        await tx.customerSession.deleteMany({
          where: { customerId: token.customerId },
        })
        await tx.customerToken.deleteMany({
          where: { customerId: token.customerId, purpose: 'PASSWORD_RESET' },
        })
      })
      res.clearCookie(sessionCookie, cookieOptions)
      res.json({ message: 'Password reset. Please sign in.' })
    } catch {
      res.status(400).json({ error: 'The link is invalid or expired.' })
    }
  })
  router.post('/change-password', async (req, res) => {
    const current = await session(req)
    if (!current) {
      res.status(401).json({ error: 'Please sign in.' })
      return
    }
    const input = z
      .object({
        currentPassword: z.string().max(1024),
        password: passwordSchema,
      })
      .strict()
      .safeParse(req.body)
    if (!input.success) {
      res.status(400).json({ error: 'Check your passwords.' })
      return
    }
    if (limited(req, res, current.customer.email)) return
    if (
      !(await verifyPassword(
        current.customer.passwordHash,
        input.data.currentPassword,
      ))
    ) {
      res.status(400).json({ error: 'Current password is incorrect.' })
      return
    }
    const passwordHash = await hashPassword(input.data.password)
    const changed = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${current.customerId} FOR UPDATE`
      await tx.$queryRaw`SELECT id FROM "CustomerSession" WHERE id = ${current.id} FOR UPDATE`
      const now = new Date()
      const active = await tx.customerSession.findFirst({
        where: {
          id: current.id,
          expiresAt: { gt: now },
          idleExpiresAt: { gt: now },
        },
      })
      const latest = await tx.customer.findUnique({
        where: { id: current.customerId },
        select: { passwordHash: true },
      })
      if (!active || latest?.passwordHash !== current.customer.passwordHash)
        return false
      await tx.customer.update({
        where: { id: current.customerId },
        data: { passwordHash },
      })
      await tx.customerSession.deleteMany({
        where: { customerId: current.customerId },
      })
      await tx.customerToken.deleteMany({
        where: { customerId: current.customerId, purpose: 'PASSWORD_RESET' },
      })
      return true
    })
    if (!changed) {
      res.status(401).json({ error: 'Session expired. Please sign in again.' })
      return
    }
    res.clearCookie(sessionCookie, cookieOptions)
    res.json({ message: 'Password changed. Please sign in again.' })
  })
  router.patch('/profile', async (req, res) => {
    const current = await session(req)
    if (!current) {
      res.status(401).json({ error: 'Please sign in.' })
      return
    }
    const input = z
      .object({ firstName: nameSchema })
      .strict()
      .safeParse(req.body)
    if (!input.success) {
      res.status(400).json({ error: 'Enter a valid first name.' })
      return
    }
    const customer = await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${current.customerId} FOR UPDATE`
      await tx.$queryRaw`SELECT id FROM "CustomerSession" WHERE id = ${current.id} FOR UPDATE`
      const now = new Date()
      const active = await tx.customerSession.findFirst({
        where: {
          id: current.id,
          expiresAt: { gt: now },
          idleExpiresAt: { gt: now },
        },
      })
      if (!active) return null
      return tx.customer.update({
        where: { id: current.customerId },
        data: { firstName: input.data.firstName },
      })
    })
    if (!customer) {
      res.status(401).json({ error: 'Please sign in.' })
      return
    }
    res.json({ customer: publicCustomer(customer) })
  })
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

  return router
}

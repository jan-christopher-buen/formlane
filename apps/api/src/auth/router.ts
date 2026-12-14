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
import { registerAccountShopping } from './accountShopping.js'
import { registerRecovery } from './recovery.js'
import { registerProfile } from './profile.js'
import { registerCheckout } from '../checkout/router.js'
import { registerAdmin } from '../admin/router.js'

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
  registerRecovery(router, {
    db,
    session,
    limited,
    deliver,
    cookieOptions,
    sessionCookie,
    generic,
    hour,
  })
  registerProfile(router, db, session, publicCustomer)
  registerAccountShopping(router, db, session)
  registerCheckout(router, db, session)
  registerAdmin(router, db, session)

  return router
}

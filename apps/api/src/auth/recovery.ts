import type { CookieOptions, Request, Response, Router } from 'express'
import type { Prisma, PrismaClient } from '@prisma/client'
import { z } from 'zod'
import {
  digest,
  opaqueToken,
  hashPassword,
  verifyPassword,
  passwordSchema,
  emailSchema,
} from './security.js'
const emailOnly = z.object({ email: emailSchema }).strict()
const tokenAndPassword = z
  .object({
    token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
    password: passwordSchema,
  })
  .strict()
type Session = Prisma.CustomerSessionGetPayload<{ include: { customer: true } }>
type Options = {
  db: PrismaClient
  session: (req: Request) => Promise<Session | null>
  limited: (req: Request, res: Response, email?: string) => boolean
  deliver: (
    to: string,
    kind: 'verify-email' | 'reset-password',
    token: string,
  ) => Promise<boolean>
  cookieOptions: CookieOptions
  sessionCookie: string
  generic: { message: string }
  hour: number
}
export function registerRecovery(
  router: Router,
  {
    db,
    session,
    limited,
    deliver,
    cookieOptions,
    sessionCookie,
    generic,
    hour,
  }: Options,
) {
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
}

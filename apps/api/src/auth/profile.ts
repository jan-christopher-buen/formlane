import type { Request, Router } from 'express'
import type { Prisma, PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { nameSchema } from './security.js'
type Session = Prisma.CustomerSessionGetPayload<{ include: { customer: true } }>
export function registerProfile(
  router: Router,
  db: PrismaClient,
  session: (req: Request) => Promise<Session | null>,
  publicCustomer: (customer: {
    id: string
    firstName: string
    email: string
  }) => { id: string; firstName: string; email: string },
) {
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
}

import type { Request, Router } from 'express'
import type { Prisma, PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { listActivity } from './activity.js'

type Session = Prisma.CustomerSessionGetPayload<{ include: { customer: true } }>
const pagination = z
  .object({
    page: z.coerce.number().int().min(1).max(10000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict()

export function registerAdmin(
  router: Router,
  db: PrismaClient,
  session: (req: Request) => Promise<Session | null>,
) {
  router.get('/admin/activity', async (req, res) => {
    const current = await session(req)
    if (!current) {
      res.status(401).json({ error: 'Please sign in.' })
      return
    }
    const input = pagination.safeParse(req.query)
    if (!input.success) {
      res.status(400).json({ error: 'Invalid input' })
      return
    }
    const result = await listActivity(
      db,
      current,
      input.data.page,
      input.data.limit,
    )
    if (result.status !== 200) {
      res.status(result.status).json({
        error: result.status === 401 ? 'Please sign in.' : 'Forbidden',
      })
      return
    }
    res.json({ data: result.data, pagination: result.pagination })
  })
}

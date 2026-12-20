import type { Request, Router } from 'express'
import type { Prisma, PrismaClient } from '@prisma/client'
import { z } from 'zod'
import { listActivity } from './activity.js'
import { dashboard, dashboardRange } from './dashboard.js'
import { registerProducts } from './products/router.js'
import { registerInventory } from './inventory/router.js'
import { registerOrders } from './orders/router.js'

type Session = Prisma.CustomerSessionGetPayload<{ include: { customer: true } }>
const pagination = z
  .object({
    scope: z.enum(['roles', 'all']).default('roles'),
    page: z.coerce.number().int().min(1).max(10000).default(1),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict()

export function registerAdmin(
  router: Router,
  db: PrismaClient,
  session: (req: Request) => Promise<Session | null>,
) {
  registerProducts(router, db, session)
  registerInventory(router, db, session)
  registerOrders(router, db, session)
  router.get('/admin/dashboard', async (req, res) => {
    const current = await session(req)
    if (!current) {
      res.status(401).json({ error: 'Please sign in.' })
      return
    }
    const input = z
      .object({
        from: z.string().optional(),
        to: z.string().optional(),
        preset: z.enum(['7', '30']).optional(),
      })
      .strict()
      .safeParse(req.query)
    const range = input.success
      ? dashboardRange(
          input.data.from,
          input.data.to,
          undefined,
          input.data.preset,
        )
      : null
    if (!range) {
      res.status(400).json({ error: 'Invalid date range.' })
      return
    }
    const result = await dashboard(db, current, range)
    if (result.status !== 200) {
      res.status(result.status).json({
        error: result.status === 401 ? 'Please sign in.' : 'Forbidden',
      })
      return
    }
    res.set('Cache-Control', 'no-store').json(result)
  })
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
      input.data.scope,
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

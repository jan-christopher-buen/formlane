import type { Request, Router } from 'express'
import type { Prisma, PrismaClient } from '@prisma/client'
import { ProductError } from '../products/errors.js'
import * as service from './service.js'
import * as validation from './validation.js'
type Session = Prisma.CustomerSessionGetPayload<{ include: { customer: true } }>
export function registerOrders(
  router: Router,
  db: PrismaClient,
  session: (req: Request) => Promise<Session | null>,
) {
  router.get('/admin/orders', async (req, res) => {
    const current = await session(req)
    if (!current) {
      res.status(401).json({ error: 'Please sign in.' })
      return
    }
    const input = validation.listQuery.safeParse(req.query)
    if (!input.success) {
      res.status(400).json({ error: 'Invalid input' })
      return
    }
    const result = await service.list(db, current, input.data)
    if (result.status !== 200) {
      res.status(result.status).json({
        error: result.status === 401 ? 'Please sign in.' : 'Forbidden',
      })
      return
    }
    res.set('Cache-Control', 'no-store').json(result)
  })
  router.get('/admin/orders/:reference', async (req, res) => {
    const current = await session(req)
    if (!current) {
      res.status(401).json({ error: 'Please sign in.' })
      return
    }
    const input = validation.reference.safeParse(req.params.reference)
    if (!input.success) {
      res.status(400).json({ error: 'Invalid input' })
      return
    }
    const result = await service.detail(db, current, input.data)
    if (result.status !== 200) {
      res.status(result.status).json({
        error: result.status === 401 ? 'Please sign in.' : 'Forbidden',
      })
      return
    }
    if (!result.data) {
      res.status(404).json({ error: 'Order not found.' })
      return
    }
    res.set('Cache-Control', 'no-store').json(result)
  })
  router.post('/admin/orders/:reference/transitions', async (req, res) => {
    const current = await session(req)
    if (!current) {
      res.status(401).json({ error: 'Please sign in.' })
      return
    }
    const ref = validation.reference.safeParse(req.params.reference),
      input = validation.transition.safeParse(req.body)
    if (!ref.success || !input.success) {
      res.status(400).json({ error: 'Invalid input' })
      return
    }
    try {
      const data = await service.transition(db, current, ref.data, input.data)
      res.set('Cache-Control', 'no-store').json({ data })
    } catch (error) {
      if (error instanceof ProductError) {
        res.status(error.status).json({ error: error.message })
        return
      }
      throw error
    }
  })
}

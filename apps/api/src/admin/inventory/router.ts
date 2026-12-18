import type { Request, Router } from 'express'
import type { Prisma, PrismaClient } from '@prisma/client'
import { ProductError } from '../products/errors.js'
import * as service from './service.js'
import * as validation from './validation.js'

type Session = Prisma.CustomerSessionGetPayload<{ include: { customer: true } }>
export function registerInventory(
  router: Router,
  db: PrismaClient,
  session: (req: Request) => Promise<Session | null>,
) {
  router.get('/admin/inventory', async (req, res) => {
    const current = await session(req)
    if (!current) {
      res.status(401).json({ error: 'Please sign in.' })
      return
    }
    const q = validation.listQuery.safeParse(req.query)
    if (!q.success) {
      res.status(400).json({ error: 'Invalid input' })
      return
    }
    const result = await service.list(db, current, q.data)
    if (result.status !== 200) {
      res.status(result.status).json({
        error: result.status === 401 ? 'Please sign in.' : 'Forbidden',
      })
      return
    }
    res.set('Cache-Control', 'no-store').json(result)
  })
  router.get('/admin/inventory/:variantId', async (req, res) => {
    const current = await session(req)
    if (!current) {
      res.status(401).json({ error: 'Please sign in.' })
      return
    }
    const id = validation.variantId.safeParse(req.params.variantId)
    const q = validation.historyQuery.safeParse(req.query)
    if (!id.success || !q.success) {
      res.status(400).json({ error: 'Invalid input' })
      return
    }
    const result = await service.detail(
      db,
      current,
      id.data,
      q.data.page,
      q.data.limit,
    )
    if (result.status !== 200) {
      res.status(result.status).json({
        error: result.status === 401 ? 'Please sign in.' : 'Forbidden',
      })
      return
    }
    if (!result.data) {
      res.status(404).json({ error: 'Inventory not found.' })
      return
    }
    res.set('Cache-Control', 'no-store').json(result)
  })
  router.post('/admin/inventory/:variantId/adjustments', async (req, res) => {
    const current = await session(req)
    if (!current) {
      res.status(401).json({ error: 'Please sign in.' })
      return
    }
    const id = validation.variantId.safeParse(req.params.variantId)
    const body = validation.adjustment.safeParse(req.body)
    if (!id.success || !body.success) {
      res.status(400).json({ error: 'Invalid input' })
      return
    }
    try {
      res
        .set('Cache-Control', 'no-store')
        .json({ data: await service.adjust(db, current, id.data, body.data) })
    } catch (error) {
      if (error instanceof ProductError) {
        res.status(error.status).json({ error: error.message })
        return
      }
      throw error
    }
  })
}

import type { Request, Response, Router } from 'express'
import type { Prisma, PrismaClient } from '@prisma/client'
import { z } from 'zod'
import * as service from './service.js'
import * as validation from './validation.js'
type Session = Prisma.CustomerSessionGetPayload<{ include: { customer: true } }>
export function registerProducts(
  router: Router,
  db: PrismaClient,
  getSession: (req: Request) => Promise<Session | null>,
) {
  function route(
    handler: (req: Request, res: Response, session: Session) => Promise<void>,
  ) {
    return async (req: Request, res: Response) => {
      const current = await getSession(req)
      if (!current) {
        res.status(401).json({ error: 'Please sign in.' })
        return
      }
      try {
        await handler(req, res, current)
      } catch (error) {
        if (error instanceof service.ProductError) {
          res.status(error.status).json({ error: error.message })
          return
        }
        throw error
      }
    }
  }
  function parse<T>(
    schema: z.ZodType<T>,
    value: unknown,
    res: Response,
  ): T | null {
    const result = schema.safeParse(value)
    if (!result.success) {
      res.status(400).json({ error: 'Invalid input' })
      return null
    }
    return result.data
  }
  router.get(
    '/admin/products',
    route(async (req, res, session) => {
      const q = parse(validation.listQuery, req.query, res)
      if (!q) return
      const result = await service.list(db, session, q)
      if (result.status !== 200) {
        res.status(result.status).json({
          error: result.status === 401 ? 'Please sign in.' : 'Forbidden',
        })
        return
      }
      res.set('Cache-Control', 'no-store').json(result)
    }),
  )
  router.get(
    '/admin/products/:id',
    route(async (req, res, session) => {
      const id = parse(validation.productId, req.params.id, res)
      if (!id) return
      const result = await service.detail(db, session, id)
      if (result.status !== 200) {
        res.status(result.status).json({
          error: result.status === 401 ? 'Please sign in.' : 'Forbidden',
        })
        return
      }
      if (!result.data) {
        res.status(404).json({ error: 'Product not found' })
        return
      }
      res.set('Cache-Control', 'no-store').json(result)
    }),
  )
  router.post(
    '/admin/products',
    route(async (req, res, session) => {
      const input = parse(validation.createProduct, req.body, res)
      if (!input) return
      res.status(201).json({ data: await service.create(db, session, input) })
    }),
  )
  router.patch(
    '/admin/products/:id',
    route(async (req, res, session) => {
      const id = parse(validation.productId, req.params.id, res)
      if (!id) return
      const input = parse(validation.editProduct, req.body, res)
      if (!input) return
      res.json({ data: await service.edit(db, session, id, input) })
    }),
  )
  for (const action of ['publish', 'archive', 'restore'] as const)
    router.post(
      `/admin/products/:id/${action}`,
      route(async (req, res, session) => {
        const id = parse(validation.productId, req.params.id, res)
        if (!id) return
        const input = parse(validation.transition, req.body, res)
        if (!input) return
        res.json({
          data: await service.changeStatus(
            db,
            session,
            id,
            input.version,
            action,
          ),
        })
      }),
    )
  router.post(
    '/admin/products/:id/variants',
    route(async (req, res, session) => {
      const id = parse(validation.productId, req.params.id, res)
      if (!id) return
      const input = parse(validation.createVariant, req.body, res)
      if (!input) return
      res
        .status(201)
        .json({ data: await service.addVariant(db, session, id, input) })
    }),
  )
  router.patch(
    '/admin/products/:id/variants/:variantId',
    route(async (req, res, session) => {
      const id = parse(validation.productId, req.params.id, res)
      if (!id) return
      const variantId = parse(validation.variantId, req.params.variantId, res)
      if (!variantId) return
      const input = parse(validation.editVariant, req.body, res)
      if (!input) return
      res.json({
        data: await service.editVariant(db, session, id, variantId, input),
      })
    }),
  )
}

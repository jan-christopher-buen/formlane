import { Router } from 'express'
import type { PrismaClient } from '@prisma/client'
import { categories, detail, filters, listProducts } from './catalog.js'
import { listingQuery, productSlug } from './validation.js'

export function catalogRouter(db: PrismaClient) {
  const router = Router()
  router.get('/products', async (req, res) => {
    const query = listingQuery.safeParse(req.query)
    if (!query.success) {
      res.status(400).json({ error: 'Invalid input' })
      return
    }
    res.json(await listProducts(db, query.data))
  })
  router.get('/products/filters', async (_req, res) => {
    res.json(await filters(db))
  })
  router.get('/products/:slug', async (req, res) => {
    const slug = productSlug.safeParse(req.params.slug)
    if (!slug.success) {
      res.status(400).json({ error: 'Invalid input' })
      return
    }
    const product = await detail(db, slug.data)
    if (!product) {
      res.status(404).json({ error: 'Product not found' })
      return
    }
    res.json({ data: product })
  })
  router.get('/categories', async (_req, res) => {
    res.json({ data: await categories(db) })
  })
  return router
}

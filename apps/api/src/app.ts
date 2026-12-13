import express from 'express'
import { handleError } from './error-handler.js'
import helmet from 'helmet'
import type { PrismaClient } from '@prisma/client'
import { catalogRouter } from './catalog/router.js'
import { shoppingRouter } from './shopping/router.js'

export function createApp(db?: PrismaClient) {
  const app = express()
  app.disable('x-powered-by')
  app.use(helmet())
  app.use(express.json({ limit: '32kb' }))
  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }))
  if (db) {
    app.use('/api', catalogRouter(db))
    app.use('/api', shoppingRouter(db))
  }
  app.use((_req, res) => res.status(404).json({ error: 'Not found' }))
  app.use(handleError)
  return app
}

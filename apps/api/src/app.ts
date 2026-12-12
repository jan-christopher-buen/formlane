import express from 'express'
import { handleError } from './error-handler.js'
import helmet from 'helmet'

export function createApp() {
  const app = express()
  app.disable('x-powered-by')
  app.use(helmet())
  app.use(express.json({ limit: '32kb' }))
  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }))
  app.use((_req, res) => res.status(404).json({ error: 'Not found' }))
  app.use(handleError)
  return app
}

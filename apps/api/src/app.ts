import express, { type ErrorRequestHandler } from 'express'
import helmet from 'helmet'

export function createApp() {
  const app = express()
  app.disable('x-powered-by')
  app.use(helmet())
  app.use(express.json({ limit: '32kb' }))
  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }))
  app.use((_req, res) => res.status(404).json({ error: 'Not found' }))
  const handleError: ErrorRequestHandler = (
    error: unknown,
    _req,
    res,
    next,
  ) => {
    void next
    const status =
      typeof error === 'object' &&
      error !== null &&
      'status' in error &&
      (error.status === 400 || error.status === 413)
        ? error.status
        : 500
    res.status(status).json({
      error:
        status === 400
          ? 'Invalid request'
          : status === 413
            ? 'Request too large'
            : 'Internal server error',
    })
  }
  app.use(handleError)
  return app
}

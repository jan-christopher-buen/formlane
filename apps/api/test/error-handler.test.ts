import express from 'express'
import request from 'supertest'
import { describe, expect, it, vi } from 'vitest'
import { handleError } from '../src/error-handler.js'

describe('error handler', () => {
  it('returns a generic 500 for unexpected errors, ignoring arbitrary status', async () => {
    const app = express()
    app.get('/', () => {
      throw Object.assign(new Error('secret database password'), {
        status: 400,
      })
    })
    app.use(handleError)
    const response = await request(app).get('/')
    expect(response.status).toBe(500)
    expect(response.body).toEqual({ error: 'Internal server error' })
    expect(response.text).not.toContain('secret')
  })
  it('delegates errors after headers have been sent', () => {
    const error = new Error('private')
    const next = vi.fn()
    handleError(error, {} as never, { headersSent: true } as never, next)
    expect(next).toHaveBeenCalledWith(error)
  })
})

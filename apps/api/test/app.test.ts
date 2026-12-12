import { describe, expect, it } from 'vitest'
import request from 'supertest'
import { createApp } from '../src/app.js'

describe('API', () => {
  it('returns health and security headers', async () => {
    const response = await request(createApp()).get('/api/health')
    expect(response.status).toBe(200)
    expect(response.body).toEqual({ status: 'ok' })
    expect(response.headers['x-content-type-options']).toBe('nosniff')
  })
  it('returns JSON for unknown routes', async () => {
    const response = await request(createApp()).get('/api/missing')
    expect(response.status).toBe(404)
    expect(response.body).toEqual({ error: 'Not found' })
  })
  it('handles malformed JSON without exposing details', async () => {
    const response = await request(createApp())
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send('{')
    expect(response.status).toBe(400)
    expect(response.body).toEqual({ error: 'Invalid request' })
  })
  it('rejects oversized bodies', async () => {
    const response = await request(createApp())
      .post('/api/health')
      .send({ data: 'x'.repeat(33000) })
    expect(response.status).toBe(413)
  })
})

it('rejects unsupported content encoding', async () => {
  const response = await request(createApp())
    .post('/api/health')
    .set('Content-Type', 'application/json')
    .set('Content-Encoding', 'unsupported')
    .send('{}')
  expect(response.status).toBe(415)
  expect(response.body).toEqual({ error: 'Unsupported encoding' })
})

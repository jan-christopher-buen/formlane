import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { requireTestDatabaseUrl } from '../src/test-database-url.js'

const db = new PrismaClient({
  adapter: new PrismaPg({
    connectionString: requireTestDatabaseUrl(
      process.env.TEST_DATABASE_URL,
      process.env.DATABASE_URL,
    ),
  }),
})
const messages: string[] = []
const app = createApp(db, {
  baseUrl: 'http://localhost:5173',
  mailer: {
    async send(mail) {
      messages.push(mail.text)
    },
  },
})
const user = `expiry-${randomUUID()}@example.test`
const expiredUser = `expiry-${randomUUID()}@example.test`
const password = 'A long test password with spaces'
const origin = 'http://localhost:5173'
const agent = request.agent(app)
let csrf = ''
const post = (path: string) =>
  agent.post(path).set('Origin', origin).set('X-CSRF-Token', csrf)
function lastToken() {
  return new URL(messages.at(-1)!.match(/https?:\/\/[^\s]+/)![0]).hash.replace(
    '#token=',
    '',
  )
}
beforeAll(async () => {
  const rows = await db.$queryRaw<
    Array<{ name: string }>
  >`SELECT current_database() AS name`
  if (
    rows[0]?.name !== new URL(process.env.TEST_DATABASE_URL!).pathname.slice(1)
  )
    throw new Error('Unexpected database')
  csrf = (await agent.get('/api/auth/csrf')).body.csrfToken
})
afterAll(async () => {
  try {
    await db.pendingRegistration.deleteMany({
      where: { email: { in: [user, expiredUser] } },
    })
    await db.customer.deleteMany({
      where: { email: { in: [user, expiredUser] } },
    })
  } finally {
    await db.$disconnect()
  }
})
it('rejects expired and malformed verification credentials', async () => {
  expect(
    (
      await post('/api/auth/register').send({
        firstName: 'Test',
        email: expiredUser,
        password,
      })
    ).status,
  ).toBe(202)
  const token = lastToken()
  await db.pendingRegistration.update({
    where: { email: expiredUser },
    data: { expiresAt: new Date(Date.now() - 1000) },
  })
  expect(
    (await post('/api/auth/verify-email').send({ token, password })).status,
  ).toBe(400)
  expect(
    (await post('/api/auth/verify-email').send({ token: 'invalid', password }))
      .status,
  ).toBe(400)
  expect(
    await db.customer.findUnique({ where: { email: expiredUser } }),
  ).toBeNull()
})
it('consumes a verification token only once under concurrent submission', async () => {
  expect(
    (
      await post('/api/auth/register').send({
        firstName: 'Test',
        email: user,
        password,
      })
    ).status,
  ).toBe(202)
  const token = lastToken()
  const results = await Promise.all([
    post('/api/auth/verify-email').send({ token, password }),
    post('/api/auth/verify-email').send({ token, password }),
  ])
  expect(results.map((r) => r.status).sort()).toEqual([200, 400])
  expect(await db.customer.count({ where: { email: user } })).toBe(1)
})
it('rejects expired reset tokens and enforces idle and absolute session expiry', async () => {
  expect(
    (await post('/api/auth/login').send({ email: user, password })).status,
  ).toBe(200)
  expect(
    (await post('/api/auth/forgot-password').send({ email: user })).status,
  ).toBe(202)
  const reset = lastToken()
  const customer = await db.customer.findUniqueOrThrow({
    where: { email: user },
  })
  await db.customerToken.updateMany({
    where: { customerId: customer.id, purpose: 'PASSWORD_RESET' },
    data: { expiresAt: new Date(Date.now() - 1000) },
  })
  expect(
    (
      await post('/api/auth/reset-password').send({
        token: reset,
        password: 'Another long test password',
      })
    ).status,
  ).toBe(400)
  await db.customerSession.updateMany({
    where: { customerId: customer.id },
    data: { idleExpiresAt: new Date(Date.now() - 1000) },
  })
  expect((await agent.get('/api/auth/session')).body.customer).toBeNull()
  expect((await agent.get('/api/auth/shopping')).status).toBe(401)
  expect(
    (await post('/api/auth/login').send({ email: user, password })).status,
  ).toBe(200)
  await db.customerSession.updateMany({
    where: { customerId: customer.id },
    data: { expiresAt: new Date(Date.now() - 1000) },
  })
  expect((await agent.get('/api/auth/session')).body.customer).toBeNull()
})

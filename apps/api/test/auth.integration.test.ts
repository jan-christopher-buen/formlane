import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { requireTestDatabaseUrl } from '../src/test-database-url.js'

const url = requireTestDatabaseUrl(
  process.env.TEST_DATABASE_URL,
  process.env.DATABASE_URL,
)
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
})
const mails: { to: string; text: string }[] = []
const app = createApp(db, {
  baseUrl: 'http://localhost:5173',
  mailer: {
    async send(mail) {
      mails.push(mail)
    },
  },
})
const email = `m5-${randomUUID()}@example.test`
const password = 'A long passphrase 😺 1234'
const secondEmail = `m5-${randomUUID()}@example.test`
const fixture = `m5-${randomUUID().replaceAll('-', '')}`
let token = ''
const origin = 'http://localhost:5173'
const agent = request.agent(app)
let csrf = ''
beforeAll(async () => {
  const rows = await db.$queryRaw<
    Array<{ name: string }>
  >`SELECT current_database() AS name`
  if (
    rows[0]?.name !== new URL(process.env.TEST_DATABASE_URL!).pathname.slice(1)
  )
    throw new Error('Unexpected database')
  await db.category.create({
    data: { id: fixture + 'cat', slug: fixture + 'cat', name: 'Test' },
  })
  await db.productType.create({
    data: { id: fixture + 'type', slug: fixture + 'type', name: 'Test' },
  })
  await db.color.create({
    data: {
      id: fixture + 'color',
      slug: fixture + 'color',
      name: 'Test',
      hex: '#000000',
    },
  })
  await db.size.create({
    data: { id: fixture + 'size', code: fixture + 'size', name: 'Test' },
  })
  await db.product.create({
    data: {
      id: fixture + 'product',
      slug: fixture + 'product',
      name: 'Test product',
      description: 'Test',
      materials: 'Test',
      careInstructions: 'Test',
      price: 10000,
      status: 'ACTIVE',
      publishedAt: new Date('2020-01-01'),
      categoryId: fixture + 'cat',
      productTypeId: fixture + 'type',
      variants: {
        create: {
          id: fixture + 'variant',
          sku: fixture + 'sku',
          colorId: fixture + 'color',
          sizeId: fixture + 'size',
          inventory: { create: { quantity: 2 } },
        },
      },
    },
  })
  const res = await agent.get('/api/auth/csrf')
  csrf = res.body.csrfToken
})
afterAll(async () => {
  try {
    await db.pendingRegistration.deleteMany({
      where: { email: { in: [email, secondEmail] } },
    })
    await db.customer.deleteMany({
      where: { email: { in: [email, secondEmail] } },
    })
    await db.product.deleteMany({ where: { id: fixture + 'product' } })
    await db.category.deleteMany({ where: { id: fixture + 'cat' } })
    await db.productType.deleteMany({ where: { id: fixture + 'type' } })
    await db.color.deleteMany({ where: { id: fixture + 'color' } })
    await db.size.deleteMany({ where: { id: fixture + 'size' } })
  } finally {
    await db.$disconnect()
  }
})
const post = (url: string) =>
  agent.post(url).set('Origin', origin).set('X-CSRF-Token', csrf)
describe('customer authentication', () => {
  it('rejects missing CSRF and unexpected origins', async () => {
    expect((await agent.post('/api/auth/register').send({})).status).toBe(403)
    expect(
      (
        await agent
          .post('/api/auth/logout')
          .set('Origin', 'https://invalid.test')
          .set('X-CSRF-Token', csrf)
      ).status,
    ).toBe(403)
  })
  it('requires strong passwords and does not create an account before verification', async () => {
    expect(
      (
        await post('/api/auth/register').send({
          firstName: 'Ada',
          email,
          password: 'short',
        })
      ).status,
    ).toBe(400)
    const r = await post('/api/auth/register').send({
      firstName: 'Ada',
      email: email.toUpperCase(),
      password,
    })
    expect(r.status).toBe(202)
    expect(await db.customer.findUnique({ where: { email } })).toBeNull()
    const pending = await db.pendingRegistration.findUniqueOrThrow({
      where: { email },
    })
    expect(pending.passwordHash).toMatch(/^\$argon2id\$/)
    expect(pending.passwordHash).not.toContain(password)
    token = new URL(
      mails.at(-1)!.text.match(/https?:\/\/[^\s]+/)![0],
    ).hash.replace('#token=', '')
    expect(pending.tokenHash).not.toBe(token)
  })
  it('prevents binding the registration password without confirmation by the link holder', async () => {
    expect(
      (
        await post('/api/auth/verify-email').send({
          token,
          password: 'A different long password',
        })
      ).status,
    ).toBe(400)
    expect(await db.customer.findUnique({ where: { email } })).toBeNull()
    expect(
      (await post('/api/auth/verify-email').send({ token, password })).status,
    ).toBe(200)
    expect(
      (await post('/api/auth/verify-email').send({ token, password })).status,
    ).toBe(400)
  })
  it('logs in using a server session and invalidates it on logout', async () => {
    expect(
      (
        await post('/api/auth/login').send({
          email,
          password: 'wrong password',
        })
      ).status,
    ).toBe(401)
    const r = await post('/api/auth/login').send({ email, password })
    expect(r.status).toBe(200)
    expect(r.body.customer).not.toHaveProperty('passwordHash')
    expect(String(r.headers['set-cookie'])).toMatch(/HttpOnly/)
    expect((await agent.get('/api/auth/session')).body.customer.email).toBe(
      email,
    )
    expect((await post('/api/auth/logout')).status).toBe(200)
    expect((await agent.get('/api/auth/session')).body.customer).toBeNull()
  })
  it('resets passwords once and revokes all existing sessions', async () => {
    expect(
      (await post('/api/auth/login').send({ email, password })).status,
    ).toBe(200)
    expect(
      (await post('/api/auth/forgot-password').send({ email })).status,
    ).toBe(202)
    const reset = new URL(
      mails.at(-1)!.text.match(/https?:\/\/[^\s]+/)![0],
    ).hash.replace('#token=', '')
    const next = 'Another long passphrase 😺'
    expect(
      (
        await post('/api/auth/reset-password').send({
          token: reset,
          password: next,
        })
      ).status,
    ).toBe(200)
    expect((await agent.get('/api/auth/session')).body.customer).toBeNull()
    expect(
      (
        await post('/api/auth/reset-password').send({
          token: reset,
          password: next,
        })
      ).status,
    ).toBe(400)
    expect(
      (await post('/api/auth/login').send({ email, password: next })).status,
    ).toBe(200)
  })
  it('isolates customer shopping and makes imports idempotent', async () => {
    const variantId = fixture + 'variant',
      slug = fixture + 'product'
    expect(
      (await post('/api/auth/shopping/wishlist').send({ slug, action: 'add' }))
        .status,
    ).toBe(200)
    expect(
      (await post('/api/auth/shopping/cart').send({ variantId, action: 'add' }))
        .status,
    ).toBe(200)
    const guest = { wishlist: [slug], cart: [{ variantId, quantity: 1 }] }
    const preview = await post('/api/auth/shopping/preview').send(guest)
    expect(preview.status).toBe(200)
    expect(preview.body.combined.cart).toEqual([{ variantId, quantity: 2 }])
    const key = 'test-idempotency-key-1234567890'
    const payload = { guest, version: preview.body.version, key }
    const [first, repeat] = await Promise.all([
      post('/api/auth/shopping/combine').send(payload),
      post('/api/auth/shopping/combine').send(payload),
    ])
    expect(first.status).toBe(200)
    expect(first.body.cart).toEqual([{ variantId, quantity: 2 }])
    expect(repeat.status).toBe(200)
    expect(repeat.body.cart).toEqual([{ variantId, quantity: 2 }])
    expect(
      (await post('/api/auth/shopping/import-status').send({ guest, key })).body
        .status,
    ).toBe('completed')
    expect(
      (
        await post('/api/auth/shopping/import-status').send({
          guest: { wishlist: [], cart: [] },
          key,
        })
      ).body.status,
    ).toBe('conflict')
    expect(
      (
        await post('/api/auth/shopping/import-status').send({
          guest,
          key: 'short',
        })
      ).status,
    ).toBe(400)
    expect(
      (
        await post('/api/auth/shopping/combine').send({
          guest,
          version: preview.body.version,
          key: 'another-key-123456789012345',
        })
      ).status,
    ).toBe(409)
    expect(
      (await db.inventory.findUniqueOrThrow({ where: { variantId } })).quantity,
    ).toBe(2)
    const other = request.agent(app)
    const otherCsrf = (await other.get('/api/auth/csrf')).body
      .csrfToken as string
    const otherPost = (path: string) =>
      other.post(path).set('Origin', origin).set('X-CSRF-Token', otherCsrf)
    expect(
      (
        await otherPost('/api/auth/register').send({
          firstName: 'Other',
          email: secondEmail,
          password,
        })
      ).status,
    ).toBe(202)
    const link = new URL(
      mails.at(-1)!.text.match(/https?:\/\/[^\s]+/)![0],
    ).hash.replace('#token=', '')
    expect(
      (
        await otherPost('/api/auth/verify-email').send({
          token: link,
          password,
        })
      ).status,
    ).toBe(200)
    expect(
      (
        await otherPost('/api/auth/login').send({
          email: secondEmail,
          password,
        })
      ).status,
    ).toBe(200)
    const isolated = await other.get('/api/auth/shopping')
    expect(
      (await otherPost('/api/auth/shopping/import-status').send({ guest, key }))
        .body.status,
    ).toBe('missing')
    expect(isolated.body.cart).toEqual([])
    expect(isolated.body.wishlist).toEqual([])
    expect(
      (
        await otherPost('/api/auth/shopping/cart').send({
          variantId,
          action: 'remove',
          customerId: 'forged',
        })
      ).status,
    ).toBe(400)
    expect((await agent.get('/api/auth/shopping')).body.cart).toEqual([
      { variantId, quantity: 2 },
    ])
  })
  it('rejects unavailable and over-capacity imports without altering account items', async () => {
    const variantId = fixture + 'variant'
    const over = { wishlist: [], cart: [{ variantId, quantity: 19 }] }
    const preview = await post('/api/auth/shopping/preview').send(over)
    expect(preview.status).toBe(200)
    expect(preview.body.combined.conflicts).toContain(
      'A combined variant exceeds 20 units. Adjust the bags before combining.',
    )
    expect(
      (
        await post('/api/auth/shopping/combine').send({
          guest: over,
          version: preview.body.version,
          key: 'capacity-test-key-1234567890',
        })
      ).status,
    ).toBe(409)
    const missing = {
      wishlist: [],
      cart: [{ variantId: 'missing-variant', quantity: 1 }],
    }
    const unavailable = await post('/api/auth/shopping/preview').send(missing)
    expect(unavailable.body.combined.conflicts).toContain(
      'Some device items are no longer available. Remove them from the device list before combining.',
    )
    expect(
      (
        await post('/api/auth/shopping/combine').send({
          guest: missing,
          version: unavailable.body.version,
          key: 'missing-test-key-1234567890',
        })
      ).status,
    ).toBe(409)
    expect((await agent.get('/api/auth/shopping')).body.cart).toEqual([
      { variantId, quantity: 2 },
    ])
  })
})

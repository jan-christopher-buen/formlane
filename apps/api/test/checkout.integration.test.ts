import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { PrismaClient, type Prisma } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { digest, opaqueToken } from '../src/auth/security.js'
import { requireTestDatabaseUrl } from '../src/test-database-url.js'
import { adjust } from '../src/admin/inventory/service.js'
import { ProductError } from '../src/admin/products/errors.js'

const url = requireTestDatabaseUrl(
  process.env.TEST_DATABASE_URL,
  process.env.DATABASE_URL,
)
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
})
const app = createApp(db, {
  baseUrl: 'http://localhost:5173',
  mailer: { async send() {} },
})
const tag = `m6${randomUUID().replaceAll('-', '')}`
const users = [tag + 'u1', tag + 'u2']
const csrf = opaqueToken()
const tokens = [opaqueToken(), opaqueToken()]
const code = tag.toUpperCase()
const address = {
  fullName: 'Mika Santos',
  mobile: '0917 000 0000',
  street: '24 Acacia Street',
  barangay: 'Central',
  city: 'Quezon City',
  region: 'Metro Manila',
  postalCode: '1100',
}
const agent = (n: number) => {
  const cookie = `formlane_session=${tokens[n]}; formlane_csrf=${csrf}`
  return {
    get: (path: string) => request(app).get(path).set('Cookie', cookie),
    post: (path: string) =>
      request(app)
        .post(path)
        .set('Cookie', cookie)
        .set('Origin', 'http://localhost:5173')
        .set('X-CSRF-Token', csrf),
  }
}
const a = agent(0),
  b = agent(1)
const cart = async (user: string, quantity = 1) =>
  db.customerCartItem.create({
    data: { customerId: user, variantId: tag + 'variant', quantity },
  })
const preview = (
  client: ReturnType<typeof agent>,
  discountCode: string | null = null,
) => client.post('/api/auth/checkout/preview').send({ discountCode })
const payload = (
  p: { version: number; quoteHash: string },
  key = 'checkout-key-123456789012345',
  discountCode: string | null = null,
) => ({
  key,
  version: p.version,
  quoteHash: p.quoteHash,
  discountCode,
  address,
})
async function removeOrders() {
  const where = { order: { customerId: { in: users } } }
  await db.discountRedemption.deleteMany({ where })
  await db.orderStatusHistory.deleteMany({ where })
  await db.orderItem.deleteMany({ where })
  await db.order.deleteMany({ where: { customerId: { in: users } } })
}
beforeAll(async () => {
  const rows = await db.$queryRaw<
    Array<{ name: string }>
  >`SELECT current_database() AS name`
  if (
    rows[0]?.name !== new URL(process.env.TEST_DATABASE_URL!).pathname.slice(1)
  )
    throw new Error('Unexpected database')
  await db.category.create({
    data: { id: tag + 'cat', slug: tag + 'cat', name: 'Test' },
  })
  await db.productType.create({
    data: { id: tag + 'type', slug: tag + 'type', name: 'Test' },
  })
  await db.color.create({
    data: {
      id: tag + 'color',
      slug: tag + 'color',
      name: 'Sand',
      hex: '#000000',
    },
  })
  await db.size.create({
    data: { id: tag + 'size', code: tag + 'size', name: 'M' },
  })
  await db.product.create({
    data: {
      id: tag + 'product',
      slug: tag + 'product',
      name: 'Original shirt',
      description: 'Test',
      materials: 'Test',
      careInstructions: 'Test',
      price: 228000,
      status: 'ACTIVE',
      publishedAt: new Date('2020-01-01'),
      categoryId: tag + 'cat',
      productTypeId: tag + 'type',
      variants: {
        create: {
          id: tag + 'variant',
          sku: tag + 'sku',
          colorId: tag + 'color',
          sizeId: tag + 'size',
          inventory: { create: { quantity: 2 } },
        },
      },
    },
  })
  await db.discount.create({
    data: { id: tag + 'discount', code, percent: 10 },
  })
  for (const [i, id] of users.entries()) {
    await db.customer.create({
      data: {
        id,
        firstName: 'Mika',
        email: `${id}@example.test`,
        passwordHash: 'unused',
        verifiedAt: new Date(),
        sessions: {
          create: {
            tokenHash: digest(tokens[i]!),
            csrfHash: digest(csrf),
            expiresAt: new Date(Date.now() + 3_600_000),
            idleExpiresAt: new Date(Date.now() + 3_600_000),
          },
        },
      },
    })
  }
})
beforeEach(async () => {
  await removeOrders()
  await db.checkoutAbandonment.deleteMany({
    where: { customerId: { in: users } },
  })
  await db.customerCartItem.deleteMany({ where: { customerId: { in: users } } })
  await db.inventory.update({
    where: { variantId: tag + 'variant' },
    data: { quantity: 2 },
  })
  await db.product.update({
    where: { id: tag + 'product' },
    data: { name: 'Original shirt', price: 228000, status: 'ACTIVE' },
  })
})
afterAll(async () => {
  try {
    await removeOrders()
    await db.customer.deleteMany({ where: { id: { in: users } } })
    await db.discount.deleteMany({ where: { id: tag + 'discount' } })
    // Retain ledger-backed fixture until the disposable database is dropped.
    await db.product.updateMany({
      where: { id: tag + 'product' },
      data: { status: 'ARCHIVED' },
    })
  } finally {
    await db.$disconnect()
  }
})
describe('checkout and orders', () => {
  it('durably abandons a missing attempt and rejects late submissions while preserving the cart', async () => {
    await cart(users[0]!)
    const p = (await preview(a)).body
    const input = payload(p)
    expect(
      (await a.post('/api/auth/checkout/abandon').send({ key: input.key }))
        .body,
    ).toEqual({ status: 'abandoned' })
    expect(
      (await a.post('/api/auth/checkout/abandon').send({ key: input.key }))
        .body,
    ).toEqual({ status: 'abandoned' })
    expect((await a.post('/api/auth/checkout/orders').send(input)).status).toBe(
      409,
    )
    expect(await db.order.count({ where: { customerId: users[0] } })).toBe(0)
    expect(
      await db.customerCartItem.count({ where: { customerId: users[0] } }),
    ).toBe(1)
    expect(
      (
        await db.inventory.findUniqueOrThrow({
          where: { variantId: tag + 'variant' },
        })
      ).quantity,
    ).toBe(2)
    expect(
      (await b.post('/api/auth/checkout/recovery').send({ key: input.key }))
        .body,
    ).toEqual({ status: 'missing' })
  })
  it('serializes abandonment against a concurrent submission', async () => {
    await cart(users[0]!)
    const p = (await preview(a)).body
    const input = payload(p)
    const [order, cancelled] = await Promise.all([
      a.post('/api/auth/checkout/orders').send(input),
      a.post('/api/auth/checkout/abandon').send({ key: input.key }),
    ])
    expect(cancelled.status).toBe(200)
    if (cancelled.body.status === 'completed') {
      expect(order.status).toBe(200)
      expect(cancelled.body.reference).toBe(order.body.reference)
      expect(
        (await a.post('/api/auth/checkout/orders').send(input)).body.reference,
      ).toBe(order.body.reference)
    } else {
      expect(cancelled.body.status).toBe('abandoned')
      expect(order.status).toBe(409)
      expect(
        (await a.post('/api/auth/checkout/orders').send(input)).status,
      ).toBe(409)
    }
    expect(await db.order.count({ where: { customerId: users[0] } })).toBe(
      cancelled.body.status === 'completed' ? 1 : 0,
    )
  })
  it('authenticates, checks CSRF, and validates input', async () => {
    expect((await request(app).get('/api/auth/orders')).status).toBe(401)
    expect(
      (
        await request(app)
          .post('/api/auth/checkout/preview')
          .send({ discountCode: null })
      ).status,
    ).toBe(403)
    expect(
      (
        await a
          .post('/api/auth/checkout/preview')
          .send({ discountCode: null, total: 1 })
      ).status,
    ).toBe(400)
    expect((await a.get('/api/auth/orders?page=0')).status).toBe(400)
  })
  it('rejects unknown and expired discount codes without changing shopping data', async () => {
    await cart(users[0]!)
    expect((await preview(a, 'UNKNOWN')).status).toBe(409)
    await db.discount.update({
      where: { code },
      data: { expiresAt: new Date('2020-01-01') },
    })
    try {
      expect((await preview(a, code)).status).toBe(409)
      expect(
        await db.customerCartItem.count({ where: { customerId: users[0] } }),
      ).toBe(1)
      expect(await db.order.count({ where: { customerId: users[0] } })).toBe(0)
    } finally {
      await db.discount.update({ where: { code }, data: { expiresAt: null } })
    }
  })
  it('places, snapshots and recovers a discounted order without repeating side effects', async () => {
    await cart(users[0]!)
    const p = await preview(a, code)
    expect(p.status).toBe(200)
    expect(p.body).toMatchObject({
      subtotal: 228000,
      discountAmount: 22800,
      shipping: 0,
      total: 205200,
    })
    expect(JSON.stringify(p.body)).not.toContain('discountId')
    const input = payload(p.body, undefined, code)
    const [first, duplicate] = await Promise.all([
      a.post('/api/auth/checkout/orders').send(input),
      a.post('/api/auth/checkout/orders').send(input),
    ])
    expect(first.status).toBe(200)
    expect(duplicate.body.reference).toBe(first.body.reference)
    const recovered = await a
      .post('/api/auth/checkout/recovery')
      .send({ key: input.key })
    expect(recovered.body).toEqual({
      status: 'completed',
      reference: first.body.reference,
    })
    expect(
      (await a.post('/api/auth/checkout/abandon').send({ key: input.key }))
        .body,
    ).toEqual({ status: 'completed', reference: first.body.reference })
    expect(
      (await b.post('/api/auth/checkout/recovery').send({ key: input.key }))
        .body,
    ).toEqual({ status: 'missing' })
    expect(
      (await a.post('/api/auth/checkout/recovery').send({ key: 'bad' })).status,
    ).toBe(400)
    expect(first.body).not.toHaveProperty('requestHash')
    expect(
      (
        await db.inventory.findUniqueOrThrow({
          where: { variantId: tag + 'variant' },
        })
      ).quantity,
    ).toBe(1)
    expect(
      await db.customerCartItem.count({ where: { customerId: users[0] } }),
    ).toBe(0)
    expect(
      await db.discountRedemption.count({ where: { customerId: users[0] } }),
    ).toBe(1)
    expect(
      (
        await a
          .post('/api/auth/checkout/orders')
          .send({ ...input, address: { ...address, city: 'Changed' } })
      ).status,
    ).toBe(409)
    expect(
      (await b.get(`/api/auth/orders/${first.body.reference}`)).status,
    ).toBe(404)
    await db.product.update({
      where: { id: tag + 'product' },
      data: { name: 'Changed shirt', price: 1 },
    })
    const detail = await a.get(`/api/auth/orders/${first.body.reference}`)
    expect(detail.body.items[0]).toMatchObject({
      productName: 'Original shirt',
      unitPrice: 228000,
    })
    expect(detail.body.history).toHaveLength(1)
    expect(
      (await a.get('/api/auth/orders?page=1&limit=1')).body.pagination.total,
    ).toBe(1)
    const summary = (await a.get('/api/auth/orders?page=1&limit=1')).body
      .data[0]
    expect(summary).not.toHaveProperty('email')
    expect(summary).not.toHaveProperty('mobile')
    expect(summary).not.toHaveProperty('street')
    expect(summary).not.toHaveProperty('fullName')
    expect(detail.body).toHaveProperty('email')
    expect(detail.body).toHaveProperty('street')
    expect((await a.get('/api/auth/orders?page=2&limit=1')).body.data).toEqual(
      [],
    )
    await cart(users[0]!)
    expect((await preview(a, code)).status).toBe(409)
  })
  it('rejects stale prices and cart versions without consuming stock', async () => {
    await cart(users[0]!)
    const p = (await preview(a)).body
    await db.product.update({
      where: { id: tag + 'product' },
      data: { price: 229000 },
    })
    expect(
      (await a.post('/api/auth/checkout/orders').send(payload(p))).status,
    ).toBe(409)
    const next = (await preview(a)).body
    await db.customer.update({
      where: { id: users[0] },
      data: { shoppingVersion: { increment: 1 } },
    })
    expect(
      (await a.post('/api/auth/checkout/orders').send(payload(next))).status,
    ).toBe(409)
    expect(
      (
        await db.inventory.findUniqueOrThrow({
          where: { variantId: tag + 'variant' },
        })
      ).quantity,
    ).toBe(2)
    expect(await db.order.count({ where: { customerId: users[0] } })).toBe(0)
  })
  it('allows only one customer to buy the final unit', async () => {
    await db.inventory.update({
      where: { variantId: tag + 'variant' },
      data: { quantity: 1 },
    })
    await cart(users[0]!)
    await cart(users[1]!)
    const [p1, p2] = await Promise.all([preview(a), preview(b)])
    const [r1, r2] = await Promise.all([
      a.post('/api/auth/checkout/orders').send(payload(p1.body)),
      b.post('/api/auth/checkout/orders').send(payload(p2.body)),
    ])
    expect([r1.status, r2.status].sort()).toEqual([200, 409])
    const completed = r1.status === 200 ? r1 : r2
    const movements = await db.inventoryMovement.findMany({
      where: { reference: completed.body.reference, reason: 'CHECKOUT' },
    })
    expect(movements).toHaveLength(1)
    expect(movements[0]).toMatchObject({
      quantityBefore: 1,
      adjustment: -1,
      quantityAfter: 0,
    })
    expect(movements[0]?.resultingVersion).toBe(
      (
        await db.inventory.findUniqueOrThrow({
          where: { variantId: tag + 'variant' },
        })
      ).version,
    )
    expect(
      (
        await db.inventory.findUniqueOrThrow({
          where: { variantId: tag + 'variant' },
        })
      ).quantity,
    ).toBe(0)
    expect(await db.order.count({ where: { customerId: { in: users } } })).toBe(
      1,
    )
    expect(
      await db.customerCartItem.count({ where: { customerId: { in: users } } }),
    ).toBe(1)
  })
  it('serializes an inventory adjustment against checkout of the final unit', async () => {
    await db.customer.update({
      where: { id: users[1] },
      data: { role: 'ADMIN' },
    })
    try {
      await db.inventory.update({
        where: { variantId: tag + 'variant' },
        data: { quantity: 1 },
      })
      await cart(users[0]!)
      const quote = (await preview(a)).body
      const stock = await db.inventory.findUniqueOrThrow({
        where: { variantId: tag + 'variant' },
      })
      const session = await db.customerSession.findFirstOrThrow({
        where: { customerId: users[1] },
      })
      const [order, adjustment] = await Promise.allSettled([
        a.post('/api/auth/checkout/orders').send(payload(quote)),
        adjust(db, { id: session.id, customerId: users[1]! }, tag + 'variant', {
          version: stock.version,
          adjustment: -1,
          reason: 'Count',
          idempotencyKey: randomUUID(),
        }),
      ])
      if (order.status === 'rejected') throw order.reason
      if (adjustment.status === 'rejected') {
        expect(adjustment.reason).toBeInstanceOf(ProductError)
        expect(adjustment.reason.status).toBe(409)
      }
      const orderStatus = order.value.status
      expect(
        [orderStatus, adjustment.status === 'fulfilled' ? 200 : 409].sort(),
      ).toEqual([200, 409])
      expect(
        (
          await db.inventory.findUniqueOrThrow({
            where: { variantId: tag + 'variant' },
          })
        ).quantity,
      ).toBe(0)
      const reference = orderStatus === 200 ? order.value.body.reference : null
      expect(await db.order.count({ where: { customerId: users[0] } })).toBe(
        orderStatus === 200 ? 1 : 0,
      )
      expect(
        await db.inventoryMovement.count({
          where: {
            inventoryId: stock.id,
            ...(reference
              ? { reference }
              : { actorId: users[1], reason: 'Count' }),
          },
        }),
      ).toBe(1)
    } finally {
      await db.customer.update({
        where: { id: users[1] },
        data: { role: 'CUSTOMER' },
      })
    }
  })
  it('serializes competing discount submissions by the same customer', async () => {
    await cart(users[0]!)
    const p = (await preview(a, code)).body
    const [first, second] = await Promise.all([
      a
        .post('/api/auth/checkout/orders')
        .send(payload(p, 'first-submission-key-123456', code)),
      a
        .post('/api/auth/checkout/orders')
        .send(payload(p, 'second-submission-key-12345', code)),
    ])
    expect([first.status, second.status].sort()).toEqual([200, 409])
    expect(
      await db.discountRedemption.count({ where: { customerId: users[0] } }),
    ).toBe(1)
    expect(await db.order.count({ where: { customerId: users[0] } })).toBe(1)
    expect(
      (
        await db.inventory.findUniqueOrThrow({
          where: { variantId: tag + 'variant' },
        })
      ).quantity,
    ).toBe(1)
  })
  it('rejects stock changes after review without modifying the cart', async () => {
    await cart(users[0]!)
    const p = (await preview(a)).body
    await db.inventory.update({
      where: { variantId: tag + 'variant' },
      data: { quantity: 1 },
    })
    expect(
      (await a.post('/api/auth/checkout/orders').send(payload(p))).status,
    ).toBe(409)
    expect(
      await db.customerCartItem.count({ where: { customerId: users[0] } }),
    ).toBe(1)
    expect(await db.order.count({ where: { customerId: users[0] } })).toBe(0)
  })
  it('rolls back inventory and cart changes if order insertion fails', async () => {
    await cart(users[0]!)
    const p = (await preview(a)).body
    const faulty = new Proxy(db, {
      get(target, key, receiver) {
        if (key !== '$transaction') return Reflect.get(target, key, receiver)
        return (fn: (tx: Prisma.TransactionClient) => Promise<unknown>) =>
          db.$transaction((tx) =>
            fn(
              new Proxy(tx, {
                get(inner, property, proxy) {
                  if (property !== 'order')
                    return Reflect.get(inner, property, proxy)
                  return new Proxy(Reflect.get(inner, property, proxy), {
                    get(delegate, method, delegated) {
                      if (method === 'create')
                        return () => {
                          throw new Error('injected test failure')
                        }
                      return Reflect.get(delegate, method, delegated)
                    },
                  })
                },
              }),
            ),
          )
      },
    }) as PrismaClient
    const faultyApp = createApp(faulty, {
      baseUrl: 'http://localhost:5173',
      mailer: { async send() {} },
    })
    {
      expect(
        (
          await request(faultyApp)
            .post('/api/auth/checkout/orders')
            .set(
              'Cookie',
              `formlane_session=${tokens[0]}; formlane_csrf=${csrf}`,
            )
            .set('Origin', 'http://localhost:5173')
            .set('X-CSRF-Token', csrf)
            .send(payload(p))
        ).status,
      ).toBe(500)
      expect(
        (
          await db.inventory.findUniqueOrThrow({
            where: { variantId: tag + 'variant' },
          })
        ).quantity,
      ).toBe(2)
      expect(
        await db.customerCartItem.count({ where: { customerId: users[0] } }),
      ).toBe(1)
      expect(await db.order.count({ where: { customerId: users[0] } })).toBe(0)
    }
  })
})

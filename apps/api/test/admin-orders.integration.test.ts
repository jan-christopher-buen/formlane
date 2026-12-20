import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient, type Prisma } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { digest, opaqueToken } from '../src/auth/security.js'
import { requireTestDatabaseUrl } from '../src/test-database-url.js'
import { transition } from '../src/admin/orders/service.js'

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
const tag = randomUUID().replaceAll('-', '')
const csrf = opaqueToken()
const tokens = [opaqueToken(), opaqueToken(), opaqueToken()]
const ids = [tag + 'admin1', tag + 'admin2', tag + 'customer']
const variants = ['c' + tag + 'one', 'c' + tag + 'two']
const client = (n: number) => ({
  get: (path: string) =>
    request(app).get(path).set('Cookie', `formlane_session=${tokens[n]}`),
  post: (path: string) =>
    request(app)
      .post(path)
      .set('Cookie', `formlane_session=${tokens[n]}; formlane_csrf=${csrf}`)
      .set('Origin', 'http://localhost:5173')
      .set('X-CSRF-Token', csrf),
})
const api = (reference: string) => `/api/auth/admin/orders/${reference}`
const key = () => randomUUID().replaceAll('-', '')
const input = (
  status: 'PREPARING' | 'SHIPPED' | 'DELIVERED' | 'CANCELLED',
  version = 1,
) => ({
  status,
  version,
  idempotencyKey: key(),
  ...(status === 'CANCELLED' ? { reason: 'Customer request' } : {}),
})
async function order(
  itemVariants = variants,
  status: 'CONFIRMED' | 'PREPARING' = 'CONFIRMED',
) {
  const reference = `FL-${randomUUID().replaceAll('-', '').slice(0, 24).toUpperCase()}`
  return db.order.create({
    data: {
      reference,
      customerId: ids[2]!,
      idempotencyKey: key(),
      requestHash: key(),
      fullName: `Literal %_ ${tag}`,
      email: 'buyer@example.test',
      mobile: '09170000000',
      street: 'Test street',
      barangay: 'Central',
      city: 'Manila',
      region: 'Metro Manila',
      postalCode: '1000',
      subtotal: 200,
      discountAmount: 20,
      shipping: 0,
      total: 180,
      discountCode: tag,
      status,
      items: {
        create: itemVariants.map((variantId, index) => ({
          variantId,
          productName: 'Historical name',
          productSlug: 'historical',
          sku: `old-${index}`,
          color: 'Historical color',
          size: 'M',
          quantity: 1,
          unitPrice: 100,
          lineTotal: 100,
        })),
      },
      history: { create: { status } },
    },
    include: { items: true },
  })
}
beforeAll(async () => {
  const identity = await db.$queryRaw<
    Array<{ name: string }>
  >`SELECT current_database() AS name`
  if (identity[0]?.name !== new URL(url).pathname.slice(1))
    throw new Error('Unexpected test database')
  await db.category.create({
    data: { id: tag + 'cat', slug: tag, name: 'Order fixture' },
  })
  await db.productType.create({
    data: { id: tag + 'type', slug: tag, name: 'Fixture' },
  })
  await db.color.create({
    data: { id: tag + 'color', slug: tag, name: 'Fixture', hex: '#123456' },
  })
  for (let n = 0; n < 2; n++)
    await db.size.create({
      data: { id: tag + 'size' + n, code: tag + n, name: `S${n}` },
    })
  await db.product.create({
    data: {
      id: tag + 'product',
      slug: tag,
      name: 'Order fixture',
      description: '',
      materials: '',
      careInstructions: '',
      price: 100,
      status: 'ACTIVE',
      categoryId: tag + 'cat',
      productTypeId: tag + 'type',
      variants: {
        create: variants.map((id, n) => ({
          id,
          sku: tag + n,
          colorId: tag + 'color',
          sizeId: tag + 'size' + n,
          inventory: { create: { quantity: 10 } },
        })),
      },
    },
  })
  for (let n = 0; n < ids.length; n++)
    await db.customer.create({
      data: {
        id: ids[n],
        email: `${ids[n]}@example.test`,
        firstName: 'Fixture',
        passwordHash: 'unused',
        verifiedAt: new Date(),
        role: n < 2 ? 'ADMIN' : 'CUSTOMER',
        sessions: {
          create: {
            tokenHash: digest(tokens[n]!),
            csrfHash: digest(csrf),
            expiresAt: new Date(Date.now() + 3600000),
            idleExpiresAt: new Date(Date.now() + 3600000),
          },
        },
      },
    })
})
afterAll(async () => {
  await db.$disconnect()
})
describe('administrator orders', () => {
  it('protects endpoints and filters literal search without disclosing delivery information', async () => {
    const created = await order()
    expect((await request(app).get('/api/auth/admin/orders')).status).toBe(401)
    expect((await client(2).get('/api/auth/admin/orders')).status).toBe(403)
    expect(
      (
        await client(2)
          .post(`${api(created.reference)}/transitions`)
          .send(input('PREPARING'))
      ).status,
    ).toBe(403)
    expect(
      (
        await client(0)
          .post(`${api(created.reference)}/transitions`)
          .send({ ...input('CANCELLED'), reason: '' })
      ).status,
    ).toBe(400)
    const found = await client(0).get(
      `/api/auth/admin/orders?search=${encodeURIComponent('%_')}`,
    )
    expect(found.status).toBe(200)
    const row = found.body.data.find(
      (o: { reference: string }) => o.reference === created.reference,
    )
    expect(row).toBeDefined()
    expect(row).not.toHaveProperty('street')
    expect(
      (await client(0).get(api(created.reference))).body.data.items[0]
        .productName,
    ).toBe('Historical name')
  })
  it('enforces transitions and optimistic concurrency', async () => {
    const created = await order()
    expect(
      (
        await client(0)
          .post(`${api(created.reference)}/transitions`)
          .send(input('SHIPPED'))
      ).status,
    ).toBe(409)
    for (const [status, version] of [
      ['PREPARING', 1],
      ['SHIPPED', 2],
      ['DELIVERED', 3],
    ] as const)
      expect(
        (
          await client(0)
            .post(`${api(created.reference)}/transitions`)
            .send(input(status, version))
        ).status,
      ).toBe(200)
    expect(
      (
        await client(0)
          .post(`${api(created.reference)}/transitions`)
          .send(input('CANCELLED', 4))
      ).status,
    ).toBe(409)
    expect(
      (
        await client(0)
          .post(`${api(created.reference)}/transitions`)
          .send(input('PREPARING', 1))
      ).status,
    ).toBe(409)
  })
  it('restores multiple items once, retaining snapshots and private history', async () => {
    const created = await order()
    const before = await db.inventory.findMany({
      where: { variantId: { in: variants } },
      orderBy: { variantId: 'asc' },
    })
    await db.product.update({
      where: { id: tag + 'product' },
      data: { status: 'ARCHIVED' },
    })
    await db.productVariant.update({
      where: { id: variants[0] },
      data: { active: false },
    })
    const body = input('CANCELLED')
    const responses = await Promise.all([
      client(0)
        .post(`${api(created.reference)}/transitions`)
        .send(body),
      client(0)
        .post(`${api(created.reference)}/transitions`)
        .send(body),
    ])
    expect(responses.map((r) => r.status)).toEqual([200, 200])
    expect(responses.map((r) => r.body.data.replayed).sort()).toEqual([
      false,
      true,
    ])
    expect(
      (
        await client(0)
          .post(`${api(created.reference)}/transitions`)
          .send({ ...body, reason: 'Other' })
      ).status,
    ).toBe(409)
    const after = await db.inventory.findMany({
      where: { variantId: { in: variants } },
      orderBy: { variantId: 'asc' },
    })
    expect(after.map((row, i) => row.quantity - before[i]!.quantity)).toEqual([
      1, 1,
    ])
    expect(
      await db.inventoryMovement.count({
        where: { reference: created.reference, reason: 'ORDER_CANCELLATION' },
      }),
    ).toBe(2)
    const customer = await client(2).get(
      `/api/auth/orders/${created.reference}`,
    )
    expect(customer.status).toBe(200)
    expect(JSON.stringify(customer.body)).not.toContain('Customer request')
    expect(JSON.stringify(customer.body)).not.toContain(ids[0])
    const persisted = await db.order.findUniqueOrThrow({
      where: { id: created.id },
      include: { items: true },
    })
    expect(persisted).toMatchObject({
      total: 180,
      discountAmount: 20,
      paymentStatus: 'SIMULATED',
      discountCode: tag,
    })
    expect(persisted.items.map((i) => i.productName)).toEqual([
      'Historical name',
      'Historical name',
    ])
  })
  it('serializes cancellation versus shipping', async () => {
    const created = await order(variants, 'PREPARING')
    const responses = await Promise.all([
      client(0)
        .post(`${api(created.reference)}/transitions`)
        .send(input('CANCELLED')),
      client(1)
        .post(`${api(created.reference)}/transitions`)
        .send(input('SHIPPED')),
    ])
    expect(responses.map((r) => r.status).sort()).toEqual([200, 409])
    const saved = await db.order.findUniqueOrThrow({
      where: { id: created.id },
    })
    expect(['CANCELLED', 'SHIPPED']).toContain(saved.status)
    expect(
      await db.inventoryMovement.count({
        where: { reference: created.reference },
      }),
    ).toBe(saved.status === 'CANCELLED' ? 2 : 0)
  })
  it('rejects missing inventory without partial restoration', async () => {
    const created = await order([variants[0]!, tag + 'missing'])
    const before = await db.inventory.findUniqueOrThrow({
      where: { variantId: variants[0] },
    })
    expect(
      (
        await client(0)
          .post(`${api(created.reference)}/transitions`)
          .send(input('CANCELLED'))
      ).status,
    ).toBe(409)
    expect(
      await db.inventory.findUniqueOrThrow({ where: { id: before.id } }),
    ).toMatchObject({ quantity: before.quantity, version: before.version })
    expect(
      await db.inventoryMovement.count({
        where: { reference: created.reference },
      }),
    ).toBe(0)
    expect(
      (await db.order.findUniqueOrThrow({ where: { id: created.id } })).status,
    ).toBe('CONFIRMED')
  })
  for (const model of ['inventoryMovement', 'adminActivity'] as const)
    it(`rolls back the actual transition when ${model} insertion fails`, async () => {
      const created = await order()
      const session = await db.customerSession.findFirstOrThrow({
        where: { customerId: ids[0] },
      })
      const before = await db.inventory.findMany({
        where: { variantId: { in: variants } },
        orderBy: { variantId: 'asc' },
      })
      const body = input('CANCELLED')
      const faulty = new Proxy(db, {
        get(target, property, receiver) {
          if (property !== '$transaction')
            return Reflect.get(target, property, receiver)
          return (fn: (tx: Prisma.TransactionClient) => Promise<unknown>) =>
            db.$transaction((tx) =>
              fn(
                new Proxy(tx, {
                  get(inner, name, proxy) {
                    if (name !== model) return Reflect.get(inner, name, proxy)
                    return new Proxy(Reflect.get(inner, name, proxy), {
                      get(delegate, method, delegated) {
                        if (method === 'create')
                          return () => {
                            throw new Error('injected failure')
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
      await expect(
        transition(faulty, session, created.reference, body),
      ).rejects.toThrow('injected failure')
      const after = await db.inventory.findMany({
        where: { variantId: { in: variants } },
        orderBy: { variantId: 'asc' },
      })
      expect(after.map((i) => [i.quantity, i.version])).toEqual(
        before.map((i) => [i.quantity, i.version]),
      )
      expect(
        await db.inventoryMovement.count({
          where: { reference: created.reference },
        }),
      ).toBe(0)
      expect(
        (await db.order.findUniqueOrThrow({ where: { id: created.id } }))
          .status,
      ).toBe('CONFIRMED')
      expect(
        (await transition(db, session, created.reference, body)).replayed,
      ).toBe(false)
    })
  it('retains redemption and removes cancelled totals from dashboard analytics', async () => {
    const created = await order()
    const discount = await db.discount.create({
      data: { code: key(), percent: 10 },
    })
    await db.discountRedemption.create({
      data: {
        discountId: discount.id,
        customerId: ids[2]!,
        orderId: created.id,
      },
    })
    const before = await client(0).get('/api/auth/admin/dashboard')
    expect(before.status).toBe(200)
    expect(
      (
        await client(0)
          .post(`${api(created.reference)}/transitions`)
          .send(input('CANCELLED'))
      ).status,
    ).toBe(200)
    const after = await client(0).get('/api/auth/admin/dashboard')
    expect(after.status).toBe(200)
    expect(
      Number(before.body.totals.sales) - Number(after.body.totals.sales),
    ).toBe(180)
    expect(before.body.totals.count - after.body.totals.count).toBe(1)
    expect(
      await db.discountRedemption.count({ where: { orderId: created.id } }),
    ).toBe(1)
  })
  it('serializes cancellation against a manual adjustment', async () => {
    const created = await order([variants[0]!])
    const before = await db.inventory.findUniqueOrThrow({
      where: { variantId: variants[0] },
    })
    const [cancel, adjust] = await Promise.all([
      client(0)
        .post(`${api(created.reference)}/transitions`)
        .send(input('CANCELLED')),
      client(1)
        .post(`/api/auth/admin/inventory/${variants[0]}/adjustments`)
        .send({
          version: before.version,
          adjustment: 2,
          reason: 'Count',
          idempotencyKey: key(),
        }),
    ])
    expect(cancel.status).toBe(200)
    expect([200, 409]).toContain(adjust.status)
    const after = await db.inventory.findUniqueOrThrow({
      where: { id: before.id },
    })
    expect(after.quantity).toBe(
      before.quantity + 1 + (adjust.status === 200 ? 2 : 0),
    )
    expect(
      await db.inventoryMovement.count({
        where: { reference: created.reference },
      }),
    ).toBe(1)
  })
  it('serializes cancellation against checkout without duplicate deductions', async () => {
    await db.product.update({
      where: { id: tag + 'product' },
      data: { status: 'ACTIVE', publishedAt: new Date('2020-01-01') },
    })
    await db.productVariant.update({
      where: { id: variants[0] },
      data: { active: true },
    })
    await db.customerCartItem.create({
      data: { customerId: ids[2]!, variantId: variants[0]!, quantity: 1 },
    })
    const preview = await client(2)
      .post('/api/auth/checkout/preview')
      .send({ discountCode: null })
    expect(preview.status).toBe(200)
    const created = await order([variants[0]!])
    const before = await db.inventory.findUniqueOrThrow({
      where: { variantId: variants[0] },
    })
    const [cancel, checkout] = await Promise.all([
      client(0)
        .post(`${api(created.reference)}/transitions`)
        .send(input('CANCELLED')),
      client(2)
        .post('/api/auth/checkout/orders')
        .send({
          key: key(),
          version: preview.body.version,
          quoteHash: preview.body.quoteHash,
          discountCode: null,
          address: {
            fullName: 'Fixture Customer',
            mobile: '09170000000',
            street: 'Test street',
            barangay: 'Central',
            city: 'Manila',
            region: 'Metro Manila',
            postalCode: '1000',
          },
        }),
    ])
    expect(cancel.status).toBe(200)
    expect([200, 409]).toContain(checkout.status)
    const after = await db.inventory.findUniqueOrThrow({
      where: { id: before.id },
    })
    expect(after.quantity).toBe(
      before.quantity + 1 - (checkout.status === 200 ? 1 : 0),
    )
    expect(
      await db.inventoryMovement.count({
        where: { reference: created.reference },
      }),
    ).toBe(1)
    if (checkout.status === 200)
      expect(
        await db.inventoryMovement.count({
          where: { reference: checkout.body.reference, reason: 'CHECKOUT' },
        }),
      ).toBe(1)
  })
  it('rejects overflow without changing either inventory row', async () => {
    const created = await order()
    const original = await db.inventory.findUniqueOrThrow({
      where: { variantId: variants[1] },
    })
    await db.inventory.update({
      where: { id: original.id },
      data: { quantity: 2147483647 },
    })
    const before = await db.inventory.findMany({
      where: { variantId: { in: variants } },
      orderBy: { variantId: 'asc' },
    })
    try {
      expect(
        (
          await client(0)
            .post(`${api(created.reference)}/transitions`)
            .send(input('CANCELLED'))
        ).status,
      ).toBe(409)
      const after = await db.inventory.findMany({
        where: { variantId: { in: variants } },
        orderBy: { variantId: 'asc' },
      })
      expect(after.map((i) => [i.quantity, i.version])).toEqual(
        before.map((i) => [i.quantity, i.version]),
      )
      expect(
        await db.inventoryMovement.count({
          where: { reference: created.reference },
        }),
      ).toBe(0)
      expect(
        (await db.order.findUniqueOrThrow({ where: { id: created.id } }))
          .status,
      ).toBe('CONFIRMED')
    } finally {
      await db.inventory.update({
        where: { id: original.id },
        data: { quantity: original.quantity },
      })
    }
  })
})

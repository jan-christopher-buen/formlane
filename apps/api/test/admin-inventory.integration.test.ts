import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient, type Prisma } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { digest, opaqueToken } from '../src/auth/security.js'
import { requireTestDatabaseUrl } from '../src/test-database-url.js'
import { adjust } from '../src/admin/inventory/service.js'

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
const csrf = opaqueToken(),
  token = opaqueToken(),
  customerToken = opaqueToken()
let adminId = '',
  customerId = '',
  categoryId = '',
  typeId = '',
  colorId = '',
  sizeId = '',
  productId = '',
  variantId = ''
const get = (path: string, t = token) =>
  request(app).get(path).set('Cookie', `formlane_session=${t}`)
const post = (path: string, t = token) =>
  request(app)
    .post(path)
    .set('Cookie', `formlane_session=${t}; formlane_csrf=${csrf}`)
    .set('Origin', 'http://localhost:5173')
    .set('X-CSRF-Token', csrf)
const path = () => `/api/auth/admin/inventory/${variantId}`
const body = (version: number, adjustment: number, key = randomUUID()) => ({
  version,
  adjustment,
  reason: 'Stock count',
  idempotencyKey: key.replaceAll('-', ''),
})
let verifiedDatabase = false
beforeAll(async () => {
  const identity = await db.$queryRaw<
    Array<{ name: string }>
  >`SELECT current_database() AS name`
  if (identity[0]?.name !== new URL(url).pathname.slice(1))
    throw new Error('Unexpected test database')
  verifiedDatabase = true
  const category = await db.category.create({
    data: { name: 'Inventory fixture', slug: tag },
  })
  categoryId = category.id
  const type = await db.productType.create({
    data: { name: 'Inventory fixture', slug: tag },
  })
  typeId = type.id
  const color = await db.color.create({
    data: { name: 'Fixture', slug: tag, hex: '#123456' },
  })
  colorId = color.id
  const size = await db.size.create({ data: { name: 'Fixture', code: tag } })
  sizeId = size.id
  const product = await db.product.create({
    data: {
      name: `Inventory ${tag}`,
      slug: tag,
      description: '',
      materials: '',
      careInstructions: '',
      price: 100,
      categoryId,
      productTypeId: typeId,
      status: 'ACTIVE',
    },
  })
  productId = product.id
  await db.productImage.createMany({
    data: [
      { productId, path: '/images/later.webp', alt: 'Later', displayOrder: 2 },
      { productId, path: '/images/first.webp', alt: 'First', displayOrder: 0 },
    ],
  })
  const variant = await db.productVariant.create({
    data: {
      productId,
      colorId,
      sizeId,
      sku: tag,
      inventory: { create: { quantity: 4 } },
    },
  })
  variantId = variant.id
  const makeUser = (role: 'ADMIN' | 'CUSTOMER', value: string) =>
    db.customer.create({
      data: {
        email: `${tag}-${role.toLowerCase()}@example.test`,
        firstName: 'Fixture',
        role,
        verifiedAt: new Date(),
        passwordHash: 'unused',
        sessions: {
          create: {
            tokenHash: digest(value),
            csrfHash: digest(csrf),
            expiresAt: new Date(Date.now() + 3600000),
            idleExpiresAt: new Date(Date.now() + 3600000),
          },
        },
      },
    })
  adminId = (await makeUser('ADMIN', token)).id
  customerId = (await makeUser('CUSTOMER', customerToken)).id
})
afterAll(async () => {
  try {
    if (!verifiedDatabase) return
    await db.customer.deleteMany({
      where: { id: { in: [adminId, customerId] } },
    })
    // Retain ledger-backed fixture until the disposable database is dropped.
    await db.product.updateMany({
      where: { id: productId },
      data: { status: 'ARCHIVED' },
    })
  } finally {
    await db.$disconnect()
  }
})
describe('admin inventory', () => {
  it('returns only the first ordered thumbnail in list and detail', async () => {
    const list = await get(`/api/auth/admin/inventory?search=${tag}`)
    expect(list.status).toBe(200)
    expect(list.body.data[0].variant.product.images).toEqual([
      { path: '/images/first.webp', alt: 'First' },
    ])
    const detail = await get(path())
    expect(detail.body.data.variant.product.images).toEqual([
      { path: '/images/first.webp', alt: 'First' },
    ])
  })
  it('requires administrator authorization and validates input', async () => {
    expect((await request(app).get('/api/auth/admin/inventory')).status).toBe(
      401,
    )
    expect((await get('/api/auth/admin/inventory', customerToken)).status).toBe(
      403,
    )
    expect(
      (await post(`${path()}/adjustments`, customerToken).send(body(1, 1)))
        .status,
    ).toBe(403)
    expect((await post(`${path()}/adjustments`).send(body(1, 0))).status).toBe(
      400,
    )
    expect(
      (
        await request(app)
          .post(`${path()}/adjustments`)
          .set('Cookie', `formlane_session=${token}`)
          .send(body(1, 1))
      ).status,
    ).toBe(403)
    expect(
      (await post(`${path()}/adjustments`).send({ ...body(1, 1), reason: '' }))
        .status,
    ).toBe(400)
  })
  it('adjusts once, rejects conflicting keys and stale or negative updates, and records history', async () => {
    const initial = (await get(path())).body.data
    const input = body(initial.version, 2)
    const first = await post(`${path()}/adjustments`).send(input)
    expect(first.status).toBe(200)
    expect(first.body.data.inventory.quantity).toBe(6)
    const replay = await post(`${path()}/adjustments`).send(input)
    expect(replay.body.data.replayed).toBe(true)
    expect(
      (await post(`${path()}/adjustments`).send({ ...input, adjustment: 3 }))
        .status,
    ).toBe(409)
    expect(
      (await post(`${path()}/adjustments`).send(body(initial.version, 1)))
        .status,
    ).toBe(409)
    expect(
      (
        await post(`${path()}/adjustments`).send(
          body(first.body.data.inventory.version, -7),
        )
      ).status,
    ).toBe(400)
    expect(
      (
        await post(`${path()}/adjustments`).send(
          body(first.body.data.inventory.version, 2147483647),
        )
      ).status,
    ).toBe(400)
    const detail = await get(path())
    expect(detail.body.movements).toHaveLength(1)
    const movement = detail.body.movements.find(
      (m: { reason: string }) => m.reason === 'Stock count',
    )
    expect(movement).toMatchObject({
      quantityBefore: 4,
      adjustment: 2,
      quantityAfter: 6,
      actorId: adminId,
    })
    await expect(
      db.inventoryMovement.update({
        where: { id: movement.id },
        data: { reason: 'Altered' },
      }),
    ).rejects.toThrow()
    expect(
      await db.adminActivity.count({
        where: { actorId: adminId, action: 'INVENTORY_ADJUSTED' },
      }),
    ).toBe(1)
    const listing = await get(
      `/api/auth/admin/inventory?search=${tag}&category=${categoryId}&stock=in`,
    )
    expect(listing.body.pagination.total).toBe(1)
    for (const special of ['%', '_', '\\']) {
      const literal = await get(
        `/api/auth/admin/inventory?category=${categoryId}&search=${encodeURIComponent(special)}`,
      )
      expect(literal.body.pagination.total).toBe(0)
    }
    await db.product.update({
      where: { id: productId },
      data: { name: `Literal %_\\ ${tag}` },
    })
    for (const special of ['%', '_', '\\']) {
      const literal = await get(
        `/api/auth/admin/inventory?category=${categoryId}&search=${encodeURIComponent(special)}`,
      )
      expect(literal.body.pagination.total).toBe(1)
    }
  })
  it('serializes concurrent stale adjustments', async () => {
    const initial = (await get(path())).body.data
    const results = await Promise.all([
      post(`${path()}/adjustments`).send(body(initial.version, 1)),
      post(`${path()}/adjustments`).send(body(initial.version, 1)),
    ])
    expect(results.map((r) => r.status).sort()).toEqual([200, 409])
  })
  it('deduplicates simultaneous identical submissions and orders history by version', async () => {
    const initial = (await get(path())).body.data
    const input = body(initial.version, 1)
    const results = await Promise.all([
      post(`${path()}/adjustments`).send(input),
      post(`${path()}/adjustments`).send(input),
    ])
    expect(results.map((r) => r.status)).toEqual([200, 200])
    expect(results.map((r) => r.body.data.replayed).sort()).toEqual([
      false,
      true,
    ])
    const conflict = await post(`${path()}/adjustments`).send({
      ...input,
      adjustment: 2,
    })
    expect(conflict.status).toBe(409)
    const detail = await get(path())
    const versions = detail.body.movements.map(
      (m: { resultingVersion: number }) => m.resultingVersion,
    )
    expect(versions).toEqual([...versions].sort((a, b) => b - a))
    expect(new Set(versions).size).toBe(versions.length)
  })
  it('rejects simultaneous conflicting payloads sharing an idempotency key', async () => {
    const initial = (await get(path())).body.data
    const input = body(initial.version, 1)
    const responses = await Promise.all([
      post(`${path()}/adjustments`).send(input),
      post(`${path()}/adjustments`).send({ ...input, adjustment: 2 }),
    ])
    expect(responses.map((response) => response.status).sort()).toEqual([
      200, 409,
    ])
    const winner = responses.find((response) => response.status === 200)!
    expect((await get(path())).body.data.quantity).toBe(
      winner.body.data.inventory.quantity,
    )
    expect(
      await db.inventoryMovement.count({
        where: { actorId: adminId, idempotencyKey: input.idempotencyKey },
      }),
    ).toBe(1)
  })
  for (const model of ['inventoryMovement', 'adminActivity'] as const) {
    it(`rolls back the real adjustment when ${model} insertion fails`, async () => {
      const session = await db.customerSession.findFirstOrThrow({
        where: { customerId: adminId },
      })
      const before = await db.inventory.findUniqueOrThrow({
        where: { variantId },
      })
      const count = await db.inventoryMovement.count({
        where: { inventoryId: before.id },
      })
      const activities = await db.adminActivity.count({
        where: { actorId: adminId },
      })
      const input = body(before.version, 1)
      const faulty = new Proxy(db, {
        get(target, key, receiver) {
          if (key !== '$transaction') return Reflect.get(target, key, receiver)
          return (fn: (tx: Prisma.TransactionClient) => Promise<unknown>) =>
            db.$transaction((tx) =>
              fn(
                new Proxy(tx, {
                  get(inner, property, proxy) {
                    if (property !== model)
                      return Reflect.get(inner, property, proxy)
                    return new Proxy(Reflect.get(inner, property, proxy), {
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
        adjust(
          faulty,
          { id: session.id, customerId: adminId },
          variantId,
          input,
        ),
      ).rejects.toThrow('injected failure')
      expect(
        await db.inventory.findUniqueOrThrow({ where: { variantId } }),
      ).toMatchObject({ quantity: before.quantity, version: before.version })
      expect(
        await db.inventoryMovement.count({ where: { inventoryId: before.id } }),
      ).toBe(count)
      expect(
        await db.adminActivity.count({ where: { actorId: adminId } }),
      ).toBe(activities)
      const retried = await adjust(
        db,
        { id: session.id, customerId: adminId },
        variantId,
        input,
      )
      expect(retried.replayed).toBe(false)
    })
  }
  it('rolls back quantity and version when movement insertion fails', async () => {
    const before = await db.inventory.findUniqueOrThrow({
      where: { variantId },
    })
    await expect(
      db.$transaction(async (tx) => {
        await tx.inventory.update({
          where: { id: before.id },
          data: { quantity: before.quantity + 1 },
        })
        await tx.inventoryMovement.create({
          data: {
            inventoryId: before.id,
            quantityBefore: before.quantity,
            adjustment: 1,
            quantityAfter: before.quantity + 2,
            resultingVersion: before.version + 1,
            reason: 'Invalid',
            actorKind: 'ADMIN',
            actorId: adminId,
          },
        })
      }),
    ).rejects.toThrow()
    expect(
      await db.inventory.findUniqueOrThrow({ where: { variantId } }),
    ).toMatchObject({ quantity: before.quantity, version: before.version })
  })
})

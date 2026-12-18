import { removeFixtureMovements } from './cleanup-inventory.js'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { digest, opaqueToken } from '../src/auth/security.js'
import { requireTestDatabaseUrl } from '../src/test-database-url.js'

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
beforeAll(async () => {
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
    await removeFixtureMovements(db, [variantId], adminId)
    await db.customer.deleteMany({
      where: { id: { in: [adminId, customerId] } },
    })
    await db.product.deleteMany({ where: { id: productId } })
    await db.category.deleteMany({ where: { id: categoryId } })
    await db.productType.deleteMany({ where: { id: typeId } })
    await db.color.deleteMany({ where: { id: colorId } })
    await db.size.deleteMany({ where: { id: sizeId } })
  } finally {
    await db.$disconnect()
  }
})
describe('admin inventory', () => {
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
  })
  it('serializes concurrent stale adjustments', async () => {
    const initial = (await get(path())).body.data
    const results = await Promise.all([
      post(`${path()}/adjustments`).send(body(initial.version, 1)),
      post(`${path()}/adjustments`).send(body(initial.version, 1)),
    ])
    expect(results.map((r) => r.status).sort()).toEqual([200, 409])
  })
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

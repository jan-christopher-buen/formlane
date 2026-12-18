import { removeFixtureMovements } from './cleanup-inventory.js'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient, type Prisma } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { digest, opaqueToken } from '../src/auth/security.js'
import { requireTestDatabaseUrl } from '../src/test-database-url.js'
import { create } from '../src/admin/products/service.js'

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
  adminToken = opaqueToken(),
  customerToken = opaqueToken(),
  otherToken = opaqueToken()
let admin: { id: string },
  customer: { id: string },
  other: { id: string },
  category: { id: string },
  productType: { id: string },
  color: { id: string },
  size: { id: string },
  secondSize: { id: string }
const client = (token: string) => ({
  get: (path: string) =>
    request(app).get(path).set('Cookie', `formlane_session=${token}`),
  post: (path: string) =>
    request(app)
      .post(path)
      .set('Cookie', `formlane_session=${token}; formlane_csrf=${csrf}`)
      .set('Origin', 'http://localhost:5173')
      .set('X-CSRF-Token', csrf),
  patch: (path: string) =>
    request(app)
      .patch(path)
      .set('Cookie', `formlane_session=${token}; formlane_csrf=${csrf}`)
      .set('Origin', 'http://localhost:5173')
      .set('X-CSRF-Token', csrf),
})
const a = client(adminToken),
  b = client(otherToken),
  c = client(customerToken)
beforeAll(async () => {
  const identity = await db.$queryRaw<
    Array<{ name: string }>
  >`SELECT current_database() AS name`
  if (identity[0]?.name !== 'formlane_test')
    throw new Error('Unexpected test database')
  category = await db.category.create({ data: { name: 'Test', slug: tag } })
  productType = await db.productType.create({
    data: { name: 'Test', slug: tag },
  })
  color = await db.color.create({
    data: { name: 'Test', slug: tag, hex: '#123456' },
  })
  size = await db.size.create({ data: { name: 'Test', code: `${tag}-a` } })
  secondSize = await db.size.create({
    data: { name: 'Other', code: `${tag}-b` },
  })
  const makeUser = (
    suffix: string,
    role: 'ADMIN' | 'CUSTOMER',
    token: string,
  ) =>
    db.customer.create({
      data: {
        email: `${tag}-${suffix}@example.test`,
        firstName: 'Test',
        passwordHash: 'unused',
        verifiedAt: new Date(),
        role,
        sessions: {
          create: {
            tokenHash: digest(token),
            csrfHash: digest(csrf),
            expiresAt: new Date(Date.now() + 3600000),
            idleExpiresAt: new Date(Date.now() + 3600000),
          },
        },
      },
    })
  admin = await makeUser('admin', 'ADMIN', adminToken)
  other = await makeUser('other', 'ADMIN', otherToken)
  customer = await makeUser('customer', 'CUSTOMER', customerToken)
})
afterAll(async () => {
  try {
    const orderWhere = { order: { customerId: customer.id } }
    await db.discountRedemption.deleteMany({ where: orderWhere })
    await db.orderStatusHistory.deleteMany({ where: orderWhere })
    await db.orderItem.deleteMany({ where: orderWhere })
    await db.order.deleteMany({ where: { customerId: customer.id } })
    await db.customer.deleteMany({
      where: { id: { in: [admin.id, other.id, customer.id] } },
    })
    const variants = await db.productVariant.findMany({
      where: { product: { categoryId: category.id } },
      select: { id: true },
    })
    await removeFixtureMovements(
      db,
      variants.map((v) => v.id),
    )
    await db.product.deleteMany({ where: { categoryId: category.id } })
    await db.category.delete({ where: { id: category.id } })
    await db.productType.delete({ where: { id: productType.id } })
    await db.color.delete({ where: { id: color.id } })
    await db.size.deleteMany({
      where: { id: { in: [size.id, secondSize.id] } },
    })
  } finally {
    await db.$disconnect()
  }
})
const input = () => ({
  name: 'Test Product',
  categoryId: category.id,
  productTypeId: productType.id,
  price: 12345,
})
describe('admin product management', () => {
  it('protects product metadata and returns catalog choices', async () => {
    expect(
      (await request(app).get('/api/auth/admin/product-metadata')).status,
    ).toBe(401)
    expect((await c.get('/api/auth/admin/product-metadata')).status).toBe(403)
    const response = await a.get('/api/auth/admin/product-metadata')
    expect(response.status).toBe(200)
    expect(response.headers['cache-control']).toBe('no-store')
    expect(response.body.data.categories).toContainEqual({
      id: category.id,
      name: 'Test',
    })
    expect(response.body.data.productTypes).toContainEqual({
      id: productType.id,
      name: 'Test',
    })
    expect(response.body.data.colors).toContainEqual({
      id: color.id,
      name: 'Test',
      hex: '#123456',
    })
    expect(response.body.data.sizes).toContainEqual({
      id: size.id,
      name: 'Test',
      code: `${tag}-a`,
    })
  })
  it('authorizes, validates, preserves snapshots and enforces lifecycle and checkout eligibility', async () => {
    expect((await request(app).get('/api/auth/admin/products')).status).toBe(
      401,
    )
    expect((await c.get('/api/auth/admin/products')).status).toBe(403)
    expect(
      (await c.post('/api/auth/admin/products').send(input())).status,
    ).toBe(403)
    expect(
      (
        await a
          .post('/api/auth/admin/products')
          .send({ ...input(), price: 1.5 })
      ).status,
    ).toBe(400)
    const created = await a.post('/api/auth/admin/products').send(input())
    expect(created.status).toBe(201)
    let product = created.body.data
    const path = `/api/auth/admin/products/${product.id}`
    expect(product.status).toBe('DRAFT')
    expect(
      (await request(app).get(`/api/products/${product.slug}`)).status,
    ).toBe(404)
    expect(
      (await a.post(`${path}/publish`).send({ version: product.version }))
        .status,
    ).toBe(422)
    const added = await a.post(`${path}/variants`).send({
      productVersion: product.version,
      sku: `  ${tag}-sku  `,
      colorId: color.id,
      sizeId: size.id,
    })
    expect(added.status).toBe(201)
    const variant = added.body.data
    expect(variant.sku).toBe(`${tag}-SKU`.toUpperCase())
    expect(variant.inventory.quantity).toBe(0)
    product = (await a.get(path)).body.data
    await db.productImage.create({
      data: {
        productId: product.id,
        path: '/images/products/test.webp',
        alt: 'Test product',
      },
    })
    const edit = await a.patch(path).send({
      version: product.version,
      description: 'Description',
      materials: 'Cotton',
      careInstructions: 'Wash cold',
    })
    expect(edit.status).toBe(200)
    product = edit.body.data
    expect(
      (await a.post(`${path}/publish`).send({ version: product.version }))
        .status,
    ).toBe(200)
    product = (await a.get(path)).body.data
    expect(
      (await request(app).get(`/api/products/${product.slug}`)).status,
    ).toBe(200)
    const list = await a.get(
      `/api/auth/admin/products?status=ACTIVE&category=${category.id}&q=Test&sort=name_asc&limit=1`,
    )
    expect(list.status).toBe(200)
    expect(list.body.data[0].id).toBe(product.id)
    await db.inventory.update({
      where: { variantId: variant.id },
      data: { quantity: 3 },
    })
    await db.customerCartItem.create({
      data: { customerId: customer.id, variantId: variant.id, quantity: 1 },
    })
    const preview = await c
      .post('/api/auth/checkout/preview')
      .send({ discountCode: null })
    expect(preview.status).toBe(200)
    const placed = await c.post('/api/auth/checkout/orders').send({
      key: `test-${tag}`,
      version: preview.body.version,
      quoteHash: preview.body.quoteHash,
      discountCode: null,
      address: {
        fullName: 'Test Person',
        mobile: '0917 000 0000',
        street: '24 Test Street',
        barangay: 'Central',
        city: 'Quezon City',
        region: 'Metro Manila',
        postalCode: '1100',
      },
    })
    expect(placed.status).toBe(200)
    const savedSlug = product.slug
    const renamed = await a
      .patch(path)
      .send({ version: product.version, name: 'Renamed Product' })
    expect(renamed.status).toBe(200)
    expect(renamed.body.data.slug).toBe(savedSlug)
    expect(
      (
        await db.orderItem.findFirstOrThrow({
          where: { order: { customerId: customer.id } },
        })
      ).productName,
    ).toBe('Test Product')
    expect(
      (
        await db.inventory.findUniqueOrThrow({
          where: { variantId: variant.id },
        })
      ).quantity,
    ).toBe(2)
    product = renamed.body.data
    const disabled = await a.patch(`${path}/variants/${variant.id}`).send({
      productVersion: product.version,
      version: product.variants[0].version,
      active: false,
    })
    expect(disabled.status).toBe(422)
    expect(
      (await db.productVariant.findUniqueOrThrow({ where: { id: variant.id } }))
        .active,
    ).toBe(true)
    const another = await a.post(`${path}/variants`).send({
      productVersion: product.version,
      sku: `second-${tag}`,
      colorId: color.id,
      sizeId: secondSize.id,
    })
    expect(another.status).toBe(201)
    product = (await a.get(path)).body.data
    const first = product.variants.find(
      (item: { id: string }) => item.id === variant.id,
    )
    expect(
      (
        await a.patch(`${path}/variants/${variant.id}`).send({
          productVersion: product.version,
          version: first.version,
          active: false,
        })
      ).status,
    ).toBe(200)
    expect(
      (
        await db.inventory.findUniqueOrThrow({
          where: { variantId: variant.id },
        })
      ).quantity,
    ).toBe(2)
    await db.customerCartItem.create({
      data: { customerId: customer.id, variantId: variant.id, quantity: 1 },
    })
    expect(
      (await c.post('/api/auth/checkout/preview').send({ discountCode: null }))
        .body.code,
    ).toBe('ITEM_UNAVAILABLE')
    product = (await a.get(path)).body.data
    const archived = await a
      .post(`${path}/archive`)
      .send({ version: product.version })
    expect(archived.status).toBe(200)
    expect((await request(app).get(`/api/products/${savedSlug}`)).status).toBe(
      404,
    )
    expect(
      (await c.post('/api/auth/checkout/preview').send({ discountCode: null }))
        .body.code,
    ).toBe('ITEM_UNAVAILABLE')
    expect(
      (
        await request(app)
          .post('/api/cart/validate')
          .send({ lines: [{ variantId: variant.id, quantity: 1 }] })
      ).body.data[0].status,
    ).toBe('unavailable')
    const restored = await a
      .post(`${path}/restore`)
      .send({ version: archived.body.data.version })
    expect(restored.body.data.status).toBe('DRAFT')
    expect((await request(app).get(`/api/products/${savedSlug}`)).status).toBe(
      404,
    )
    expect(
      (
        await a
          .post(`${path}/publish`)
          .send({ version: restored.body.data.version })
      ).status,
    ).toBe(200)
    const events = await db.adminActivity.findMany({
      where: { resourceId: { in: [product.id, variant.id] } },
    })
    expect(events.map((event) => event.action)).toEqual(
      expect.arrayContaining([
        'PRODUCT_CREATED',
        'PRODUCT_UPDATED',
        'PRODUCT_PUBLISHED',
        'PRODUCT_ARCHIVED',
        'PRODUCT_RESTORED',
        'VARIANT_CREATED',
      ]),
    )
    expect(
      events.every((event) => JSON.stringify(event.summary) === '{}'),
    ).toBe(true)
    expect(
      (await a.get('/api/auth/admin/activity?scope=all')).body.data.some(
        (event: { resourceId: string }) => event.resourceId === product.id,
      ),
    ).toBe(true)
  })
  it('rejects normalized SKU and combination conflicts and stale concurrent changes', async () => {
    const [createdOne, createdTwo] = await Promise.all([
      a.post('/api/auth/admin/products').send(input()),
      b.post('/api/auth/admin/products').send(input()),
    ])
    expect([createdOne.status, createdTwo.status]).toEqual([201, 201])
    const one = createdOne.body.data
    const two = createdTwo.body.data
    expect(one.slug).not.toBe(two.slug)
    const path = `/api/auth/admin/products/${one.id}`
    const v = await a.post(`${path}/variants`).send({
      productVersion: one.version,
      sku: `SKU-${tag}`,
      colorId: color.id,
      sizeId: size.id,
    })
    expect(v.status).toBe(201)
    const current = (await a.get(path)).body.data
    expect(
      (
        await a.post(`${path}/variants`).send({
          productVersion: current.version,
          sku: `other-${tag}`,
          colorId: color.id,
          sizeId: size.id,
        })
      ).status,
    ).toBe(409)
    expect(
      (
        await a.post(`/api/auth/admin/products/${two.id}/variants`).send({
          productVersion: two.version,
          sku: ` sku-${tag.toLowerCase()} `,
          colorId: color.id,
          sizeId: secondSize.id,
        })
      ).status,
    ).toBe(409)
    const third = (await a.post('/api/auth/admin/products').send(input())).body
      .data
    const concurrentSku = `race-${tag}`
    const [raceOne, raceTwo] = await Promise.all([
      a.post(`/api/auth/admin/products/${two.id}/variants`).send({
        productVersion: two.version,
        sku: concurrentSku,
        colorId: color.id,
        sizeId: size.id,
      }),
      b.post(`/api/auth/admin/products/${third.id}/variants`).send({
        productVersion: third.version,
        sku: ` ${concurrentSku.toUpperCase()} `,
        colorId: color.id,
        sizeId: size.id,
      }),
    ])
    expect([raceOne.status, raceTwo.status].sort()).toEqual([201, 409])
    await db.productVariant.update({
      where: { id: v.body.data.id },
      data: { sku: `\tlegacy-${tag}\t` },
    })
    const latestTwo = (await a.get(`/api/auth/admin/products/${two.id}`)).body
      .data
    expect(
      (
        await a.post(`/api/auth/admin/products/${two.id}/variants`).send({
          productVersion: latestTwo.version,
          sku: `legacy-${tag}`,
          colorId: color.id,
          sizeId: secondSize.id,
        })
      ).status,
    ).toBe(409)
    const [first, second] = await Promise.all([
      a.patch(path).send({ version: current.version, name: 'Concurrent A' }),
      b.patch(path).send({ version: current.version, name: 'Concurrent B' }),
    ])
    expect([first.status, second.status].sort()).toEqual([200, 409])
    const latest = (await a.get(path)).body.data
    const staleVariant = await a
      .patch(`${path}/variants/${v.body.data.id}`)
      .send({
        productVersion: latest.version,
        version: v.body.data.version,
        active: false,
      })
    expect(staleVariant.status).toBe(409)
    const freshVariant = await db.productVariant.findUniqueOrThrow({
      where: { id: v.body.data.id },
    })
    const [variantOne, variantTwo] = await Promise.all([
      a.patch(`${path}/variants/${freshVariant.id}`).send({
        productVersion: latest.version,
        version: freshVariant.version,
        active: false,
      }),
      b.patch(`${path}/variants/${freshVariant.id}`).send({
        productVersion: latest.version,
        version: freshVariant.version,
        sku: `new-${tag}`,
      }),
    ])
    expect([variantOne.status, variantTwo.status].sort()).toEqual([200, 409])
    expect(
      (
        await db.inventory.findUniqueOrThrow({
          where: { variantId: v.body.data.id },
        })
      ).quantity,
    ).toBe(0)
    await db.customer.update({
      where: { id: other.id },
      data: { role: 'CUSTOMER' },
    })
    expect((await b.get(path)).status).toBe(403)
    await db.customerSession.deleteMany({ where: { customerId: other.id } })
    expect((await b.get(path)).status).toBe(401)
    expect(
      (await b.patch(path).send({ version: latest.version, name: 'Denied' }))
        .status,
    ).toBe(401)
  })
  it('rolls product creation back when activity insertion fails', async () => {
    const session = await db.customerSession.findFirstOrThrow({
      where: { customerId: admin.id },
    })
    const failing = new Proxy(db, {
      get(target, key, receiver) {
        if (key === '$transaction')
          return (fn: (tx: Prisma.TransactionClient) => unknown) =>
            db.$transaction(async (tx) =>
              fn(
                new Proxy(tx, {
                  get(inner, property, innerReceiver) {
                    if (property === 'adminActivity')
                      return {
                        create: async () => {
                          throw new Error('audit failed')
                        },
                      }
                    return Reflect.get(inner, property, innerReceiver)
                  },
                }),
              ),
            )
        return Reflect.get(target, key, receiver)
      },
    })
    await expect(
      create(failing, session, {
        ...input(),
        name: 'Rollback only',
        description: '',
        materials: '',
        careInstructions: '',
      }),
    ).rejects.toThrow('audit failed')
    expect(
      await db.product.count({
        where: { name: 'Rollback only', categoryId: category.id },
      }),
    ).toBe(0)
  })
})

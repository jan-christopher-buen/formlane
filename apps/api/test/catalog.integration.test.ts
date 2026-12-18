import { randomUUID } from 'node:crypto'
import { beforeAll, afterAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import request from 'supertest'
import { requireTestDatabaseUrl } from '../src/test-database-url.js'
import { createApp } from '../src/app.js'

const url = requireTestDatabaseUrl(
  process.env.TEST_DATABASE_URL,
  process.env.DATABASE_URL,
)
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
})
const app = createApp(db)
const prefix = `m22-test-${randomUUID().replaceAll('-', '').slice(0, 16)}-`
const sizeS = `${prefix}s`
const sizeM = `${prefix}m`
const sentinel = `${prefix}unrelated`
let ownsFixtures = false
beforeAll(async () => {
  const identity = await db.$queryRaw<
    Array<{ name: string }>
  >`SELECT current_database() AS name`
  if (
    identity[0]?.name !==
    new URL(process.env.TEST_DATABASE_URL!).pathname.slice(1)
  )
    throw new Error('Unexpected test database identity')
  await db.$transaction(async (tx) => {
    await tx.category.createMany({
      data: [
        {
          id: prefix + 'cat',
          name: 'Test category',
          slug: prefix + 'category',
        },
        {
          id: prefix + 'hidden',
          name: 'Hidden',
          slug: prefix + 'hidden',
          active: false,
        },
        { id: prefix + 'special', name: 'Special', slug: prefix + 'special' },
      ],
    })
    await tx.productType.create({
      data: { id: prefix + 'type', name: 'Test type', slug: prefix + 'type' },
    })
    await tx.color.createMany({
      data: [
        {
          id: prefix + 'red',
          name: 'Red',
          slug: prefix + 'red',
          hex: '#FF0000',
        },
        {
          id: prefix + 'blue',
          name: 'Blue',
          slug: prefix + 'blue',
          hex: '#0000FF',
        },
        {
          id: prefix + 'hidden-color',
          name: 'Hidden',
          slug: prefix + 'hidden-color',
          hex: '#AABBCC',
        },
        {
          id: prefix + 'inactive-color',
          name: 'Inactive',
          slug: prefix + 'inactive-color',
          hex: '#CCDDEE',
        },
      ],
    })
    await tx.color.create({
      data: { id: sentinel, name: 'Unrelated', slug: sentinel, hex: '#123456' },
    })
    await tx.size.createMany({
      data: [
        { id: prefix + 's', name: 'Small', code: sizeS, displayOrder: 1 },
        { id: prefix + 'm', name: 'Medium', code: sizeM, displayOrder: 2 },
      ],
    })
    const base = {
      description: 'Fixture',
      materials: 'Cotton',
      careInstructions: 'Wash cold',
      price: 10000,
      status: 'ACTIVE' as const,
      categoryId: prefix + 'cat',
      productTypeId: prefix + 'type',
      publishedAt: new Date('2020-01-01'),
    }
    for (const [id, name, override] of [
      ['a', 'Alpha', {}],
      ['b', 'Beta', {}],
      ['draft', 'Draft', { status: 'DRAFT' as const }],
      ['archived', 'Archived', { status: 'ARCHIVED' as const }],
      ['future', 'Future', { publishedAt: new Date('2999-01-01') }],
      ['hidden', 'Hidden', { categoryId: prefix + 'hidden' }],
      ['inactive', 'Inactive', {}],
      ['percent', 'Special 50% cotton', { categoryId: prefix + 'special' }],
      ['underscore', 'Special under_score', { categoryId: prefix + 'special' }],
      ['backslash', 'Special back\\slash', { categoryId: prefix + 'special' }],
      ['plain', 'Special ordinary', { categoryId: prefix + 'special' }],
    ] as const)
      await tx.product.create({
        data: {
          ...base,
          ...override,
          id: prefix + id,
          slug: prefix + id,
          name,
        },
      })
    for (const [id, product, color, size, active, stock] of [
      ['as', 'a', 'red', 's', true, 2],
      ['am', 'a', 'blue', 'm', true, 0],
      ['bs', 'b', 'red', 's', true, null],
      ['draft', 'draft', 'red', 's', true, 4],
      ['archived', 'archived', 'red', 's', true, 4],
      ['future', 'future', 'red', 's', true, 4],
      ['hidden', 'hidden', 'hidden-color', 's', true, 4],
      ['inactive', 'inactive', 'inactive-color', 's', false, 4],
      ['percent', 'percent', 'red', 's', true, 1],
      ['underscore', 'underscore', 'red', 's', true, 1],
      ['backslash', 'backslash', 'red', 's', true, 1],
      ['plain', 'plain', 'red', 's', true, 1],
    ] as const) {
      await tx.productVariant.create({
        data: {
          id: prefix + id,
          productId: prefix + product,
          colorId: prefix + color,
          sizeId: prefix + size,
          sku: prefix + id,
          active,
          ...(stock === null
            ? {}
            : { inventory: { create: { quantity: stock } } }),
        },
      })
    }
  })
  ownsFixtures = true
})
afterAll(async () => {
  try {
    if (ownsFixtures)
      await db.$transaction(async (tx) => {
        await tx.product.deleteMany({
          where: {
            id: {
              in: [
                'a',
                'b',
                'draft',
                'archived',
                'future',
                'hidden',
                'inactive',
                'percent',
                'underscore',
                'backslash',
                'plain',
              ].map((x) => prefix + x),
            },
          },
        })
        await tx.category.deleteMany({
          where: {
            id: { in: [prefix + 'cat', prefix + 'hidden', prefix + 'special'] },
          },
        })
        await tx.productType.deleteMany({ where: { id: prefix + 'type' } })
        await tx.color.deleteMany({
          where: {
            id: {
              in: [
                prefix + 'red',
                prefix + 'blue',
                prefix + 'hidden-color',
                prefix + 'inactive-color',
              ],
            },
          },
        })
        await tx.size.deleteMany({
          where: { id: { in: [prefix + 's', prefix + 'm'] } },
        })
        expect(
          await tx.color.findUnique({ where: { id: sentinel } }),
        ).not.toBeNull()
        await tx.color.delete({ where: { id: sentinel } })
      })
  } finally {
    await db.$disconnect()
  }
})
describe('catalog API and database constraints', () => {
  it('quotes authoritative prices without exposing or changing inventory', async () => {
    const before = await db.inventory.findUnique({
      where: { variantId: prefix + 'as' },
    })
    const res = await request(app)
      .post('/api/cart/validate')
      .send({
        lines: [
          { variantId: prefix + 'as', quantity: 2 },
          { variantId: prefix + 'am', quantity: 1 },
          { variantId: prefix + 'draft', quantity: 1 },
          { variantId: prefix + 'bs', quantity: 1 },
          { variantId: prefix + 'inactive', quantity: 1 },
          { variantId: prefix + 'missing', quantity: 1 },
        ],
      })
    expect(res.status).toBe(200)
    expect(res.body.data.map((x: { status: string }) => x.status)).toEqual([
      'available',
      'insufficient',
      'unavailable',
      'insufficient',
      'unavailable',
      'unavailable',
    ])
    expect(res.body.data[0].lineTotal).toBe(20000)
    expect(res.body.subtotal).toBe(20000)
    expect(JSON.stringify(res.body)).not.toContain('inventory')
    expect(
      await db.inventory.findUnique({ where: { variantId: prefix + 'as' } }),
    ).toEqual(before)
  })
  it('rejects invalid cart requests and batches public wishlist entries', async () => {
    for (const lines of [
      [{ variantId: prefix + 'as', quantity: 0 }],
      [{ variantId: prefix + 'as', quantity: 21 }],
      [{ variantId: prefix + 'as', quantity: 1, price: 1 }],
      [
        { variantId: prefix + 'as', quantity: 1 },
        { variantId: prefix + 'as', quantity: 1 },
      ],
      Array.from({ length: 51 }, (_, i) => ({
        variantId: 'item' + i,
        quantity: 1,
      })),
    ]) {
      expect(
        (await request(app).post('/api/cart/validate').send({ lines })).status,
      ).toBe(400)
    }
    const res = await request(app)
      .post('/api/wishlist/products')
      .send({ slugs: [prefix + 'a', prefix + 'draft'] })
    expect(res.status).toBe(200)
    expect(res.body.data.map((x: { slug: string }) => x.slug)).toEqual([
      prefix + 'a',
    ])
  })

  it('lists visible products, sorts, paginates, and filters names case-insensitively', async () => {
    const res = await request(app)
      .get('/api/products')
      .query({
        category: prefix + 'category',
        q: 'A',
        sort: 'name_asc',
        limit: '1',
        page: '2',
      })
    expect(res.status).toBe(200)
    expect(res.body.data.map((p: { name: string }) => p.name)).toEqual(['Beta'])
    expect(res.body.pagination).toMatchObject({ total: 2, totalPages: 2 })
  })
  it.each([
    ['%', 'Special 50% cotton'],
    ['_', 'Special under_score'],
    ['\\', 'Special back\\slash'],
    ['sPeCiAl 50', 'Special 50% cotton'],
  ])('treats search %s as a literal substring', async (q, expected) => {
    const res = await request(app)
      .get('/api/products')
      .query({ category: prefix + 'special', q })
    expect(res.status).toBe(200)
    expect(res.body.pagination.total).toBe(1)
    expect(res.body.data.map((p: { name: string }) => p.name)).toEqual([
      expected,
    ])
  })
  it('orders equal prices consistently and keeps inventory quantities private', async () => {
    const res = await request(app)
      .get('/api/products')
      .query({ category: prefix + 'category', sort: 'price_asc' })
    expect(res.body.data.map((p: { name: string }) => p.name)).toEqual([
      'Alpha',
      'Beta',
    ])
    expect(JSON.stringify(res.body)).not.toContain('quantity')
    const empty = await request(app)
      .get('/api/products')
      .query({ category: prefix + 'category', q: 'not-found' })
    expect(empty.body.pagination).toEqual({
      page: 1,
      limit: 12,
      total: 0,
      totalPages: 0,
    })
  })
  it('requires the same active variant to match color, size and stock', async () => {
    const res = await request(app)
      .get('/api/products')
      .query({ color: prefix + 'blue', size: sizeS, inStock: 'true' })
    expect(res.body.pagination.total).toBe(0)
    const yes = await request(app)
      .get('/api/products')
      .query({
        color: prefix + 'red',
        size: sizeS,
        inStock: 'true',
        category: prefix + 'category',
      })
    expect(yes.body.data.map((p: { name: string }) => p.name)).toEqual([
      'Alpha',
    ])
  })
  it('rejects out-of-range price filters before database access', async () => {
    for (const price of ['2147483648', '999999999999999999999', '-1', '1.2']) {
      const res = await request(app)
        .get('/api/products')
        .query({ minPrice: price })
      expect(res.status).toBe(400)
      expect(res.body).toEqual({ error: 'Invalid input' })
    }
    for (const price of ['0', '2147483647'])
      expect(
        (await request(app).get('/api/products').query({ maxPrice: price }))
          .status,
      ).toBe(200)
  })
  it('filters price and availability with accurate totals and validates input', async () => {
    const out = await request(app)
      .get('/api/products')
      .query({
        category: prefix + 'category',
        inStock: 'false',
        minPrice: '10000',
        maxPrice: '10000',
        sort: 'price_desc',
      })
    expect(out.status).toBe(200)
    expect(out.body.pagination.total).toBe(2)
    expect(out.body.data.map((p: { name: string }) => p.name).sort()).toEqual([
      'Alpha',
      'Beta',
    ])
    expect(
      (
        await request(app)
          .get('/api/products')
          .query({ minPrice: '10001', maxPrice: '10000' })
      ).status,
    ).toBe(400)
    expect(
      (
        await request(app)
          .get('/api/products')
          .query({ page: ['1', '2'] })
      ).status,
    ).toBe(400)
  })
  it('excludes hidden products and provides stock-safe details', async () => {
    const res = await request(app).get('/api/products/' + prefix + 'a')
    expect(res.status).toBe(200)
    expect(
      res.body.data.variants.map((v: { available: boolean }) => v.available),
    ).toEqual([true, false])
    expect(JSON.stringify(res.body)).not.toContain('quantity')
    for (const slug of [
      'draft',
      'archived',
      'future',
      'hidden',
      'inactive',
      'missing',
    ])
      expect(
        (await request(app).get('/api/products/' + prefix + slug)).status,
      ).toBe(404)
    const out = await request(app).get('/api/products/' + prefix + 'b')
    expect(out.body.data.available).toBe(false)
  })
  it('returns categories, public filter options, and empty search results', async () => {
    expect(
      (await request(app).get('/api/categories')).body.data.some(
        (c: { slug: string }) => c.slug === prefix + 'category',
      ),
    ).toBe(true)
    const meta = await request(app).get('/api/products/filters')
    expect(
      meta.body.colors.some((c: { slug: string }) =>
        [prefix + 'hidden-color', prefix + 'inactive-color'].includes(c.slug),
      ),
    ).toBe(false)
    expect(
      meta.body.colors.some((c: { slug: string }) => c.slug === prefix + 'red'),
    ).toBe(true)
    expect(
      (await request(app).get('/api/products').query({ q: 'NoMatchXYZ987' }))
        .body.data,
    ).toEqual([])
  })
  it('enforces database constraints independently', async () => {
    const variant = {
      productId: prefix + 'a',
      colorId: prefix + 'red',
      sizeId: prefix + 's',
    }
    await expect(
      db.productVariant.create({
        data: { ...variant, sizeId: prefix + 'm', sku: prefix + 'as' },
      }),
    ).rejects.toMatchObject({ code: 'P2002' })
    await expect(
      db.productVariant.create({
        data: { ...variant, sku: prefix + 'unique' },
      }),
    ).rejects.toMatchObject({ code: 'P2002' })
    await expect(
      db.inventory.update({
        where: { variantId: prefix + 'as' },
        data: { quantity: -1 },
      }),
    ).rejects.toThrow()
    for (const price of [-1, 0])
      await expect(
        db.product.update({ where: { id: prefix + 'a' }, data: { price } }),
      ).rejects.toThrow()
    await expect(
      db.color.update({
        where: { id: prefix + 'red' },
        data: { hex: 'invalid' },
      }),
    ).rejects.toThrow()
    expect(
      (
        await db.color.update({
          where: { id: prefix + 'red' },
          data: { hex: '#ABCDEF' },
        })
      ).hex,
    ).toBe('#ABCDEF')
    expect(
      (
        await db.inventory.update({
          where: { variantId: prefix + 'am' },
          data: { quantity: 0 },
        })
      ).quantity,
    ).toBe(0)
  })
})

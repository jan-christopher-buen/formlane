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
const prefix = 'm22-test-'
let ownsFixtures = false
beforeAll(async () => {
  const identity = await db.$queryRaw<
    Array<{ name: string }>
  >`SELECT current_database() AS name`
  if (identity[0]?.name !== 'formlane_test')
    throw new Error('Unexpected test database identity')
  if (
    (await db.category.count({ where: { id: { startsWith: prefix } } })) ||
    (await db.product.count({ where: { id: { startsWith: prefix } } }))
  )
    throw new Error('Test fixture namespace already exists')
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
      ],
    })
    await tx.size.createMany({
      data: [
        { id: prefix + 's', name: 'Small', code: 'M22S', displayOrder: 1 },
        { id: prefix + 'm', name: 'Medium', code: 'M22M', displayOrder: 2 },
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
      ['hidden', 'hidden', 'red', 's', true, 4],
      ['inactive', 'inactive', 'red', 's', false, 4],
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
        await tx.product.deleteMany({ where: { id: { startsWith: prefix } } })
        await tx.category.deleteMany({ where: { id: { startsWith: prefix } } })
        await tx.productType.deleteMany({
          where: { id: { startsWith: prefix } },
        })
        await tx.color.deleteMany({ where: { id: { startsWith: prefix } } })
        await tx.size.deleteMany({ where: { id: { startsWith: prefix } } })
      })
  } finally {
    await db.$disconnect()
  }
})
describe('catalog API and database constraints', () => {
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
  it('requires the same active variant to match color, size and stock', async () => {
    const res = await request(app)
      .get('/api/products')
      .query({ color: prefix + 'blue', size: 'M22S', inStock: 'true' })
    expect(res.body.pagination.total).toBe(0)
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
      meta.body.colors.some((c: { slug: string }) => c.slug === prefix + 'red'),
    ).toBe(true)
    expect(
      (await request(app).get('/api/products').query({ q: 'NoMatchXYZ987' }))
        .body.data,
    ).toEqual([])
  })
  it('rejects duplicate SKUs, duplicate variant combinations and invalid prices and stock', async () => {
    const variant = {
      productId: prefix + 'a',
      colorId: prefix + 'red',
      sizeId: prefix + 's',
    }
    await expect(
      db.productVariant.create({ data: { ...variant, sku: prefix + 'as' } }),
    ).rejects.toThrow()
    await expect(
      db.productVariant.create({
        data: { ...variant, sku: prefix + 'unique' },
      }),
    ).rejects.toThrow()
    await expect(
      db.inventory.update({
        where: { variantId: prefix + 'as' },
        data: { quantity: -1 },
      }),
    ).rejects.toThrow()
    await expect(
      db.product.update({ where: { id: prefix + 'a' }, data: { price: 0 } }),
    ).rejects.toThrow()
  })
})

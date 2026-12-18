import { randomUUID } from 'node:crypto'
import { afterAll, expect, it } from 'vitest'
import { PrismaClient, type Prisma } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import request from 'supertest'
import { seedCatalog } from '../scripts/seed-data.js'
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
afterAll(() => db.$disconnect())

it('manages seeded catalog IDs and preserves administrator changes on reseeding', async () => {
  const rollback = new Error('intentional rollback')
  try {
    await db.$transaction(
      async (tx) => {
        const identity = await tx.$queryRaw<
          Array<{ name: string }>
        >`SELECT current_database() AS name`
        if (
          identity[0]?.name !==
          new URL(process.env.TEST_DATABASE_URL!).pathname.slice(1)
        )
          throw new Error('Unexpected test database')
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(675224298)`
        const client = new Proxy(tx, {
          get(target, key, receiver) {
            if (key === '$transaction')
              return (fn: (inner: Prisma.TransactionClient) => unknown) =>
                fn(tx)
            return Reflect.get(target, key, receiver)
          },
        }) as unknown as PrismaClient
        await seedCatalog(client)
        const csrf = opaqueToken(),
          token = opaqueToken()
        const admin = await tx.customer.create({
          data: {
            email: `${randomUUID()}@example.test`,
            firstName: 'Admin',
            passwordHash: 'unused',
            role: 'ADMIN',
            verifiedAt: new Date(),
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
        const app = createApp(client, {
          baseUrl: 'http://localhost:5173',
          mailer: { async send() {} },
        })
        const get = (path: string) =>
          request(app).get(path).set('Cookie', `formlane_session=${token}`)
        const post = (path: string) =>
          request(app)
            .post(path)
            .set('Cookie', `formlane_session=${token}; formlane_csrf=${csrf}`)
            .set('Origin', 'http://localhost:5173')
            .set('X-CSRF-Token', csrf)
        const patch = (path: string) =>
          request(app)
            .patch(path)
            .set('Cookie', `formlane_session=${token}; formlane_csrf=${csrf}`)
            .set('Origin', 'http://localhost:5173')
            .set('X-CSRF-Token', csrf)
        const put = (path: string) =>
          request(app)
            .put(path)
            .set('Cookie', `formlane_session=${token}; formlane_csrf=${csrf}`)
            .set('Origin', 'http://localhost:5173')
            .set('X-CSRF-Token', csrf)
        const base = '/api/auth/admin/products',
          path = `${base}/seed-product-cotton-shirt`
        const listed = await get(
          `${base}?category=seed-category-women&q=Cotton`,
        )
        expect(listed.status).toBe(200)
        expect(
          listed.body.data.some(
            (item: { id: string }) => item.id === 'seed-product-cotton-shirt',
          ),
        ).toBe(true)
        let result = await get(path)
        expect(result.status).toBe(200)
        let product = result.body.data
        const variant = product.variants.find(
          (v: { id: string }) => v.id === 'seed-variant-cotton-shirt-ink',
        )
        expect(variant).toBeDefined()
        await tx.inventory.update({
          where: { variantId: variant.id },
          data: { quantity: 37 },
        })
        await tx.customerCartItem.create({
          data: { customerId: admin.id, variantId: variant.id, quantity: 1 },
        })
        result = await patch(`${path}/variants/${variant.id}`).send({
          productVersion: product.version,
          version: variant.version,
          active: false,
        })
        expect(result.status).toBe(200)
        product = (await get(path)).body.data
        result = await patch(path).send({
          version: product.version,
          name: 'Administrator shirt',
          description: 'Administrator description',
        })
        expect(result.status).toBe(200)
        product = result.body.data
        result = await put(`${path}/images`).send({
          version: product.version,
          images: [
            {
              id: product.images[0].id,
              alt: 'Custom',
              colorId: 'seed-color-sand',
            },
          ],
        })
        expect(result.status).toBe(200)
        product = result.body.data
        await seedCatalog(client)
        const preserved = (await get(path)).body.data
        expect(preserved.name).toBe('Administrator shirt')
        expect(preserved.description).toBe('Administrator description')
        expect(preserved.version).toBe(product.version)
        expect(
          preserved.images.map((image: { path: string }) => image.path),
        ).toEqual(['/images/products/cotton-shirt/main.webp'])
        expect(preserved.images[0].alt).toBe('Custom')
        expect(
          preserved.variants.find((v: { id: string }) => v.id === variant.id)
            .active,
        ).toBe(false)
        expect(
          (
            await tx.inventory.findUniqueOrThrow({
              where: { variantId: variant.id },
            })
          ).quantity,
        ).toBe(37)
        expect(
          await tx.customerCartItem.count({
            where: { customerId: admin.id, variantId: variant.id },
          }),
        ).toBe(1)
        result = await post(`${path}/archive`).send({
          version: preserved.version,
        })
        expect(result.status).toBe(200)
        result = await put(`${path}/images`).send({
          version: result.body.data.version,
          images: [],
        })
        expect(result.status).toBe(200)
        await seedCatalog(client)
        product = (await get(path)).body.data
        expect(product.images).toEqual([])
        expect(product.status).toBe('ARCHIVED')
        result = await post(`${path}/restore`).send({
          version: product.version,
        })
        expect(result.status).toBe(200)
        expect(result.body.data.status).toBe('DRAFT')
        await tx.productImage.create({
          data: {
            productId: product.id,
            path: '/images/products/cotton-shirt/main.webp',
            alt: 'Custom',
          },
        })
        result = await post(`${path}/publish`).send({
          version: result.body.data.version,
        })
        expect(result.status).toBe(200)
        const created = await post(base).send({
          name: 'Generated product',
          categoryId: 'seed-category-women',
          productTypeId: 'seed-type-shirts',
          price: 100,
        })
        expect(created.status).toBe(201)
        expect(created.body.data.id).toMatch(/^c[a-z0-9]+$/)
        const added = await post(
          `${base}/${created.body.data.id}/variants`,
        ).send({
          productVersion: created.body.data.version,
          sku: 'TEST-GENERATED',
          colorId: 'seed-color-ink',
          sizeId: 'seed-size-M',
        })
        expect(added.status).toBe(201)
        expect(added.body.data.inventory.quantity).toBe(0)
        expect((await get(`${base}/seed-category-women`)).status).toBe(400)
        expect((await get(`${base}?category=seed-color-ink`)).status).toBe(400)
        expect(
          (
            await patch(`${path}/variants/seed-product-cotton-shirt`).send({
              productVersion: 1,
              version: 1,
              active: true,
            })
          ).status,
        ).toBe(400)
        expect(
          (
            await post(base).send({
              name: 'Invalid',
              categoryId: 'seed-type-shirts',
              productTypeId: 'seed-type-shirts',
              price: 100,
            })
          ).status,
        ).toBe(400)
        const events = await tx.adminActivity.findMany({
          where: { actorId: admin.id },
        })
        expect(events.map((event) => event.action)).toEqual(
          expect.arrayContaining([
            'PRODUCT_UPDATED',
            'PRODUCT_ARCHIVED',
            'PRODUCT_RESTORED',
            'PRODUCT_PUBLISHED',
            'VARIANT_UPDATED',
            'VARIANT_CREATED',
          ]),
        )
        expect(events.some((event) => event.resourceId === variant.id)).toBe(
          true,
        )
        expect(
          events.some(
            (event) => event.resourceId === 'seed-product-cotton-shirt',
          ),
        ).toBe(true)
        throw rollback
      },
      { timeout: 60000 },
    )
  } catch (error) {
    if (error === rollback) return
    throw error
  }
  throw new Error('Fixture unexpectedly committed')
}, 65000)

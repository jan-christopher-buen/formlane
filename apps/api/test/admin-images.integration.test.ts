import { randomUUID } from 'node:crypto'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import request from 'supertest'
import sharp from 'sharp'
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
const token = opaqueToken(),
  customerToken = opaqueToken(),
  csrf = opaqueToken(),
  tag = randomUUID().replaceAll('-', '')
let root: string, productId: string, colorId: string, image: Buffer
const app = createApp(db, {
  baseUrl: 'http://localhost:5173',
  mailer: { async send() {} },
})
const upload = (version: number, access = token) =>
  request(app)
    .post(`/api/auth/admin/products/${productId}/images`)
    .set('Cookie', `formlane_session=${access}; formlane_csrf=${csrf}`)
    .set('Origin', 'http://localhost:5173')
    .set('X-CSRF-Token', csrf)
    .field('version', String(version))
    .field('metadata', JSON.stringify([{ alt: 'Image', colorId }]))
    .attach('images', image, 'image.png')
const get = () =>
  request(app)
    .get(`/api/auth/admin/products/${productId}`)
    .set('Cookie', `formlane_session=${token}`)
const put = (body: object) =>
  request(app)
    .put(`/api/auth/admin/products/${productId}/images`)
    .set('Cookie', `formlane_session=${token}; formlane_csrf=${csrf}`)
    .set('Origin', 'http://localhost:5173')
    .set('X-CSRF-Token', csrf)
    .send(body)
beforeAll(async () => {
  const identity = await db.$queryRaw<
    Array<{ name: string }>
  >`SELECT current_database() AS name`
  if (
    identity[0]?.name !==
    new URL(process.env.TEST_DATABASE_URL!).pathname.slice(1)
  )
    throw new Error('Unexpected test database')
  root = await mkdtemp(join(tmpdir(), 'formlane-image-integration-'))
  process.env.IMAGE_STORAGE_ROOT = root
  const category = await db.category.create({
    data: { name: 'Image test', slug: tag },
  })
  const type = await db.productType.create({
    data: { name: 'Image test', slug: tag },
  })
  const color = await db.color.create({
    data: { name: 'Image test', slug: tag, hex: '#123456' },
  })
  const size = await db.size.create({ data: { name: 'Image test', code: tag } })
  colorId = color.id
  const product = await db.product.create({
    data: {
      name: 'Image test',
      slug: tag,
      description: 'Description',
      materials: 'Cotton',
      careInstructions: 'Wash',
      price: 100,
      categoryId: category.id,
      productTypeId: type.id,
      variants: {
        create: {
          colorId,
          sizeId: size.id,
          sku: `IMG-${tag}`,
          inventory: { create: { quantity: 7 } },
        },
      },
    },
  })
  productId = product.id
  for (const [access, role] of [
    [token, 'ADMIN'],
    [customerToken, 'CUSTOMER'],
  ] as const)
    await db.customer.create({
      data: {
        email: `${tag}-${role.toLowerCase()}@example.test`,
        firstName: 'Test',
        passwordHash: 'unused',
        verifiedAt: new Date(),
        role,
        sessions: {
          create: {
            tokenHash: digest(access),
            csrfHash: digest(csrf),
            expiresAt: new Date(Date.now() + 3600000),
            idleExpiresAt: new Date(Date.now() + 3600000),
          },
        },
      },
    })
  image = await sharp({
    create: { width: 16, height: 8, channels: 3, background: 'red' },
  })
    .png()
    .toBuffer()
})
afterAll(async () => {
  delete process.env.IMAGE_STORAGE_ROOT
  await db.$disconnect()
  await rm(root, { recursive: true, force: true })
})
it('authorizes uploads and safely manages attached image metadata and versions', async () => {
  const initial = (await get()).body.data
  expect((await upload(initial.version, customerToken)).status).toBe(403)
  expect(
    (
      await request(app)
        .post(`/api/auth/admin/products/${productId}/images`)
        .attach('images', image, 'image.png')
    ).status,
  ).toBe(403)
  expect(
    (
      await request(app)
        .patch(`/api/auth/admin/products/${productId}`)
        .set('Cookie', `formlane_session=${token}; formlane_csrf=${csrf}`)
        .set('Origin', 'http://localhost:5173')
        .set('X-CSRF-Token', csrf)
        .send({
          version: initial.version,
          images: [{ path: '/images/products/evil.webp', alt: 'Bad' }],
        })
    ).status,
  ).toBe(400)
  const first = await upload(initial.version)
  expect(first.status).toBe(201)
  const current = first.body.data
  expect(current.images).toHaveLength(1)
  expect(current.images[0].path).toMatch(
    /^\/api\/product-images\/[a-f0-9]{48}\/1600\.webp$/,
  )
  const before = await readdir(root)
  expect((await upload(initial.version)).status).toBe(409)
  expect(await readdir(root)).toEqual(before)
  const [one, two] = await Promise.all([
    upload(current.version),
    upload(current.version),
  ])
  expect([one.status, two.status].sort()).toEqual([201, 409])
  const latest = (await get()).body.data
  expect(latest.images).toHaveLength(2)
  expect(
    (
      await put({
        version: latest.version,
        images: [{ id: 'seed-image-other', alt: 'Bad', colorId: null }],
      })
    ).status,
  ).toBe(400)
  const edited = await put({
    version: latest.version,
    images: latest.images
      .slice()
      .reverse()
      .map((x: { id: string }) => ({
        id: x.id,
        alt: 'Reordered',
        colorId: null,
      })),
  })
  expect(edited.status).toBe(200)
  expect(edited.body.data.images[0].id).toBe(latest.images[1].id)
  const removed = await put({
    version: edited.body.data.version,
    images: [{ id: latest.images[0].id, alt: 'Kept', colorId: null }],
  })
  expect(removed.status).toBe(200)
  expect((await readdir(root)).length).toBe(2)
  const stock = await db.inventory.findFirstOrThrow({
    where: { variant: { productId } },
  })
  expect(stock.quantity).toBe(7)
  expect(
    await db.adminActivity.count({
      where: { resourceId: productId, action: 'PRODUCT_UPDATED' },
    }),
  ).toBe(4)
}, 30000)
it('bounds multipart uploads and protects publication and the image limit', async () => {
  let product = (await get()).body.data
  const endpoint = `/api/auth/admin/products/${productId}/images`
  const post = () =>
    request(app)
      .post(endpoint)
      .set('Cookie', `formlane_session=${token}; formlane_csrf=${csrf}`)
      .set('Origin', 'http://localhost:5173')
      .set('X-CSRF-Token', csrf)
  const bad = await post()
    .field('version', String(product.version))
    .field('metadata', JSON.stringify([{ alt: 'Bad', colorId }]))
    .attach('images', Buffer.from('not an image'), 'spoof.png')
  expect(bad.status).toBe(400)
  const oversized = await post()
    .field('version', String(product.version))
    .field('metadata', JSON.stringify([{ alt: 'Too large', colorId }]))
    .attach('images', Buffer.alloc(10 * 1024 * 1024 + 1), 'large.png')
  expect(oversized.status).toBe(400)
  const multi = await post()
    .field('version', String(product.version))
    .field(
      'metadata',
      JSON.stringify([
        { alt: 'First', colorId },
        { alt: 'Second', colorId: null },
      ]),
    )
    .attach('images', image, 'first.png')
    .attach('images', image, 'second.png')
  expect(multi.status).toBe(201)
  product = multi.body.data
  expect(product.images).toHaveLength(3)
  const wrongColor = await put({
    version: product.version,
    images: product.images.map((x: { id: string }) => ({
      id: x.id,
      alt: 'Bad color',
      colorId: 'seed-color-other',
    })),
  })
  expect(wrongColor.status).toBe(400)
  await db.productImage.createMany({
    data: Array.from({ length: 17 }, (_, i) => ({
      productId,
      path: '/images/products/test.webp',
      alt: `Fixture ${i}`,
      displayOrder: i + 3,
    })),
  })
  const count = await upload(product.version)
  expect(count.status).toBe(409)
  product = (await get()).body.data
  expect(product.images).toHaveLength(20)
  const oldPath = product.images[0].path
  const replacement = await post()
    .field('version', String(product.version))
    .field(
      'metadata',
      JSON.stringify([
        { alt: 'Replacement', colorId, replaceId: product.images[0].id },
      ]),
    )
    .attach('images', image, 'replacement.png')
  expect(replacement.status).toBe(201)
  expect(replacement.body.data.images).toHaveLength(20)
  expect(replacement.body.data.images[0].path).not.toBe(oldPath)
  expect(await readdir(root)).toContain(oldPath.split('/')[3])
  await db.product.update({
    where: { id: productId },
    data: { status: 'ACTIVE' },
  })
  product = (await get()).body.data
  expect((await put({ version: product.version, images: [] })).status).toBe(422)
  expect((await get()).body.data.images).toHaveLength(20)
}, 30000)
it('rolls back image metadata if activity logging fails and retains an uncertain staged file', async () => {
  const product = (await get()).body.data
  const session = await db.customerSession.findFirstOrThrow({
    where: { tokenHash: digest(token) },
  })
  const failing = new Proxy(db, {
    get(target, key, receiver) {
      if (key === '$transaction')
        return (
          fn: (
            tx: import('@prisma/client').Prisma.TransactionClient,
          ) => unknown,
        ) =>
          db.$transaction(async (tx) =>
            fn(
              new Proxy(tx, {
                get(inner, property, innerReceiver) {
                  if (property === 'adminActivity')
                    return {
                      create: async () => {
                        throw new Error('simulated audit failure')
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
  const before = await readdir(root)
  const { attachImages } = await import('../src/images/service.js')
  const { LocalImageStorage } = await import('../src/images/storage.js')
  await expect(
    attachImages(
      failing,
      session,
      productId,
      {
        version: product.version,
        files: [image],
        metadata: [
          { alt: 'Replacement', colorId, replaceId: product.images[0].id },
        ],
      },
      new LocalImageStorage(root),
    ),
  ).rejects.toThrow('simulated audit failure')
  const after = (await get()).body.data
  expect(after.version).toBe(product.version)
  expect(after.images[0].path).toBe(product.images[0].path)
  const staged = await readdir(root)
  expect(staged.length).toBe(before.length + 1)
  const orphan = staged.find((key) => !before.includes(key))!
  expect(
    (
      await request(app)
        .get(`/api/product-images/${orphan}/800.webp`)
        .set('Cookie', `formlane_session=${token}`)
    ).status,
  ).toBe(404)
}, 30000)
it('serves only eligible catalog images, admin previews and owned order snapshots', async () => {
  const current = (await get()).body.data
  const path: string = current.images[0].path
  const admin = () =>
    request(app).get(path).set('Cookie', `formlane_session=${token}`)
  const customer = () =>
    request(app).get(path).set('Cookie', `formlane_session=${customerToken}`)
  await db.product.update({
    where: { id: productId },
    data: { status: 'DRAFT' },
  })
  expect((await request(app).get(path)).status).toBe(404)
  expect((await customer()).status).toBe(404)
  const preview = await admin()
  expect(preview.status).toBe(200)
  expect(preview.headers['content-type']).toContain('image/webp')
  expect(preview.headers['cache-control']).toContain('no-store')
  await db.product.update({
    where: { id: productId },
    data: { status: 'ACTIVE', publishedAt: new Date(Date.now() - 1000) },
  })
  expect((await request(app).get(path)).status).toBe(200)
  const owner = await db.customer.findFirstOrThrow({
    where: { sessions: { some: { tokenHash: digest(customerToken) } } },
  })
  const variant = await db.productVariant.findFirstOrThrow({
    where: { productId },
  })
  await db.order.create({
    data: {
      reference: `FL-${tag.slice(0, 24).toUpperCase()}`,
      customerId: owner.id,
      idempotencyKey: tag,
      requestHash: tag,
      fullName: 'Test Person',
      email: 'test@example.test',
      mobile: '09170000000',
      street: 'Test',
      barangay: 'Test',
      city: 'Test',
      region: 'Test',
      postalCode: '1000',
      subtotal: 100,
      discountAmount: 0,
      shipping: 0,
      total: 100,
      items: {
        create: {
          variantId: variant.id,
          productName: 'Snapshot',
          productSlug: tag,
          sku: variant.sku,
          color: 'Test',
          size: 'Test',
          imagePath: path,
          imageAlt: 'Snapshot',
          quantity: 1,
          unitPrice: 100,
          lineTotal: 100,
        },
      },
    },
  })
  await db.product.update({
    where: { id: productId },
    data: { status: 'ARCHIVED' },
  })
  expect((await request(app).get(path)).status).toBe(404)
  expect((await customer()).status).toBe(200)
  await db.productImage.delete({ where: { id: current.images[0].id } })
  expect((await admin()).status).toBe(404)
  expect((await customer()).status).toBe(200)
  expect(
    (await request(app).get('/api/product-images/../../etc/passwd')).status,
  ).toBe(404)
  await rm(join(root, path.split('/')[3]!), { recursive: true, force: true })
  expect((await customer()).status).toBe(404)
}, 30000)

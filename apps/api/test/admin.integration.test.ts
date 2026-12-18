import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it } from 'vitest'
import { PrismaClient, type Prisma } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { digest, hashPassword, opaqueToken } from '../src/auth/security.js'
import {
  listActivity,
  recordActivity,
  setLocalAdminRole,
} from '../src/admin/activity.js'
import { requireTestDatabaseUrl } from '../src/test-database-url.js'

const url = requireTestDatabaseUrl(
  process.env.TEST_DATABASE_URL,
  process.env.DATABASE_URL,
)
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
})
const rollback = Symbol('rollback')
async function isolated(
  test: (tx: Prisma.TransactionClient, client: PrismaClient) => Promise<void>,
) {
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
        const client = new Proxy(tx, {
          get(target, key, receiver) {
            if (key === '$transaction')
              return async (fn: (tx: Prisma.TransactionClient) => unknown) =>
                fn(tx)
            return Reflect.get(target, key, receiver)
          },
        }) as unknown as PrismaClient
        await test(tx, client)
        throw rollback
      },
      { timeout: 30000, isolationLevel: 'RepeatableRead' },
    )
  } catch (error) {
    if (error !== rollback) throw error
  }
}
afterAll(async () => db.$disconnect())

describe('administrator foundation', () => {
  it('invalidates all sessions only on changes and allows fresh login', async () =>
    isolated(async (tx, client) => {
      const password = 'A sufficiently long password'
      const customer = await tx.customer.create({
        data: {
          email: `${randomUUID()}@example.test`,
          firstName: 'Test',
          passwordHash: await hashPassword(password),
          verifiedAt: new Date(),
        },
      })
      const app = createApp(client, {
        baseUrl: 'http://localhost:5173',
        mailer: { async send() {} },
      })
      const a = request.agent(app),
        b = request.agent(app)
      const csrfA = (await a.get('/api/auth/csrf')).body.csrfToken as string
      const csrfB = (await b.get('/api/auth/csrf')).body.csrfToken as string
      for (const [agent, csrf] of [
        [a, csrfA],
        [b, csrfB],
      ] as const) {
        expect(
          (
            await agent
              .post('/api/auth/login')
              .set('Origin', 'http://localhost:5173')
              .set('X-CSRF-Token', csrf)
              .send({ email: customer.email, password })
          ).status,
        ).toBe(200)
      }
      expect(await setLocalAdminRole(client, customer.email, 'CUSTOMER')).toBe(
        'unchanged',
      )
      expect(
        await tx.customerSession.count({ where: { customerId: customer.id } }),
      ).toBe(2)
      expect(await setLocalAdminRole(client, customer.email, 'ADMIN')).toBe(
        'changed',
      )
      for (const agent of [a, b])
        expect((await agent.get('/api/auth/session')).body.customer).toBeNull()
      expect(
        (
          await a
            .post('/api/auth/login')
            .set('Origin', 'http://localhost:5173')
            .set('X-CSRF-Token', csrfA)
            .send({ email: customer.email, password })
        ).status,
      ).toBe(200)
      expect((await a.get('/api/auth/admin/activity')).status).toBe(200)
      expect(await setLocalAdminRole(client, customer.email, 'ADMIN')).toBe(
        'unchanged',
      )
      expect((await a.get('/api/auth/admin/activity')).status).toBe(200)
      expect(await setLocalAdminRole(client, customer.email, 'CUSTOMER')).toBe(
        'changed',
      )
      expect((await a.get('/api/auth/admin/activity')).status).toBe(401)
    }))
  it('enforces authentication, roles, revocation, expiry, and strict registration', async () =>
    isolated(async (tx, client) => {
      const customer = await tx.customer.create({
        data: {
          email: `${randomUUID()}@example.test`,
          firstName: 'Test',
          passwordHash: 'not-a-real-hash',
          verifiedAt: new Date(),
        },
      })
      const token = opaqueToken(),
        csrf = opaqueToken(),
        now = Date.now()
      const session = await tx.customerSession.create({
        data: {
          customerId: customer.id,
          tokenHash: digest(token),
          csrfHash: digest(csrf),
          expiresAt: new Date(now + 60000),
          idleExpiresAt: new Date(now + 60000),
        },
      })
      const app = createApp(client, {
        baseUrl: 'http://localhost:5173',
        mailer: { async send() {} },
      })
      const cookie = [`formlane_session=${token}`, `formlane_csrf=${csrf}`]
      expect((await request(app).get('/api/auth/admin/activity')).status).toBe(
        401,
      )
      expect(
        (
          await request(app)
            .get('/api/auth/admin/activity')
            .set('Cookie', cookie)
        ).status,
      ).toBe(403)
      expect(
        (
          await request(app)
            .post('/api/auth/register')
            .set('Cookie', cookie)
            .set('Origin', 'http://localhost:5173')
            .set('X-CSRF-Token', csrf)
            .send({
              email: customer.email,
              firstName: 'Test',
              password: 'This is a long password',
              role: 'ADMIN',
            })
        ).status,
      ).toBe(400)
      expect(
        (await tx.customer.findUniqueOrThrow({ where: { id: customer.id } }))
          .role,
      ).toBe('CUSTOMER')
      await tx.customer.update({
        where: { id: customer.id },
        data: { role: 'ADMIN' },
      })
      expect(
        (
          await request(app)
            .get('/api/auth/admin/activity')
            .set('Cookie', cookie)
        ).status,
      ).toBe(200)
      expect(
        (
          await request(app)
            .get('/api/auth/admin/activity?page=0')
            .set('Cookie', cookie)
        ).status,
      ).toBe(400)
      await tx.customer.update({
        where: { id: customer.id },
        data: { role: 'CUSTOMER' },
      })
      expect(
        (
          await request(app)
            .get('/api/auth/admin/activity')
            .set('Cookie', cookie)
        ).status,
      ).toBe(403)
      await tx.customer.update({
        where: { id: customer.id },
        data: { role: 'ADMIN' },
      })
      await tx.customerSession.update({
        where: { id: session.id },
        data: { expiresAt: new Date(now - 1) },
      })
      expect(
        (
          await request(app)
            .get('/api/auth/admin/activity')
            .set('Cookie', cookie)
        ).status,
      ).toBe(401)
    }))
  it('provisions only existing accounts, logs changes atomically and paginates sanitized entries', async () =>
    isolated(async (tx, client) => {
      const customer = await tx.customer.create({
        data: {
          email: `${randomUUID()}@example.test`,
          firstName: 'Test',
          passwordHash: 'not-a-real-hash',
          verifiedAt: new Date(),
        },
      })
      expect(
        await setLocalAdminRole(client, 'missing@example.test', 'ADMIN'),
      ).toBe('not-found')
      expect(await setLocalAdminRole(client, customer.email, 'ADMIN')).toBe(
        'changed',
      )
      expect(await setLocalAdminRole(client, customer.email, 'ADMIN')).toBe(
        'unchanged',
      )
      expect(
        (await tx.customer.findUniqueOrThrow({ where: { id: customer.id } }))
          .role,
      ).toBe('ADMIN')
      const events = await tx.adminActivity.findMany({
        where: { resourceId: customer.id },
      })
      expect(events).toHaveLength(1)
      expect(events[0]!.summary).toEqual({
        previousRole: 'CUSTOMER',
        newRole: 'ADMIN',
      })
      expect(JSON.stringify(events)).not.toContain(customer.email)
      expect(JSON.stringify(events)).not.toContain('password')
      const token = opaqueToken(),
        now = Date.now()
      await tx.customerSession.create({
        data: {
          customerId: customer.id,
          tokenHash: digest(token),
          csrfHash: digest(opaqueToken()),
          expiresAt: new Date(now + 60000),
          idleExpiresAt: new Date(now + 60000),
        },
      })
      const app = createApp(client, {
        baseUrl: 'http://localhost:5173',
        mailer: { async send() {} },
      })
      await recordActivity(tx, {
        actor: { kind: 'ADMIN', id: customer.id },
        action: 'ADMIN_ROLE_GRANTED',
        resourceType: 'CUSTOMER',
        resourceId: customer.id,
        summary: { previousRole: 'CUSTOMER', newRole: 'ADMIN' },
      })
      const result = await request(app)
        .get('/api/auth/admin/activity?page=1&limit=1')
        .set('Cookie', [`formlane_session=${token}`])
      expect(result.status).toBe(200)
      expect(result.body.data).toHaveLength(1)
      expect(result.body.pagination.limit).toBe(1)
      const second = await request(app)
        .get('/api/auth/admin/activity?page=2&limit=1')
        .set('Cookie', [`formlane_session=${token}`])
      expect(second.status).toBe(200)
      expect(second.body.data).toHaveLength(1)
      expect(second.body.data[0].id).not.toBe(result.body.data[0].id)
      expect(await setLocalAdminRole(client, customer.email, 'CUSTOMER')).toBe(
        'changed',
      )
    }))
  it('rejects sensitive or unknown activity fields before writing', async () =>
    isolated(async (tx) => {
      const customer = await tx.customer.create({
        data: {
          email: `${randomUUID()}@example.test`,
          firstName: 'Test',
          passwordHash: 'not-a-real-hash',
          verifiedAt: new Date(),
        },
      })
      await expect(
        recordActivity(tx, {
          actor: { kind: 'LOCAL_PROVISIONER' },
          action: 'ADMIN_ROLE_GRANTED',
          resourceType: 'CUSTOMER',
          resourceId: customer.id,
          summary: {
            previousRole: 'CUSTOMER',
            newRole: 'ADMIN',
            password: 'secret',
          },
        } as never),
      ).rejects.toThrow()
      expect(
        await tx.adminActivity.count({ where: { resourceId: customer.id } }),
      ).toBe(0)
    }))
})

it('rolls back a role change if its activity record cannot be written', async () => {
  const customer = await db.customer.create({
    data: {
      email: `${randomUUID()}@example.test`,
      firstName: 'Test',
      passwordHash: 'not-a-real-hash',
      verifiedAt: new Date(),
    },
  })
  try {
    const session = await db.customerSession.create({
      data: {
        customerId: customer.id,
        tokenHash: digest(opaqueToken()),
        csrfHash: digest(opaqueToken()),
        expiresAt: new Date(Date.now() + 60000),
        idleExpiresAt: new Date(Date.now() + 60000),
      },
    })
    const failing = new Proxy(db, {
      get(target, key, receiver) {
        if (key === '$transaction')
          return (fn: (tx: Prisma.TransactionClient) => unknown) =>
            db.$transaction(async (tx) => {
              const wrapped = new Proxy(tx, {
                get(inner, property, innerReceiver) {
                  if (property === 'adminActivity')
                    return {
                      create: async () => {
                        throw new Error('Simulated audit failure')
                      },
                    }
                  return Reflect.get(inner, property, innerReceiver)
                },
              })
              return fn(wrapped)
            })
        return Reflect.get(target, key, receiver)
      },
    })
    await expect(
      setLocalAdminRole(failing, customer.email, 'ADMIN'),
    ).rejects.toThrow('Simulated audit failure')
    expect(
      (await db.customer.findUniqueOrThrow({ where: { id: customer.id } }))
        .role,
    ).toBe('CUSTOMER')
    expect(
      await db.adminActivity.count({ where: { resourceId: customer.id } }),
    ).toBe(0)
    expect(
      await db.customerSession.findUnique({ where: { id: session.id } }),
    ).not.toBeNull()
  } finally {
    await db.customer.delete({ where: { id: customer.id } })
  }
})

it('enforces append-only activity records in PostgreSQL', async () =>
  isolated(async (tx) => {
    const customer = await tx.customer.create({
      data: {
        email: `${randomUUID()}@example.test`,
        firstName: 'Test',
        passwordHash: 'not-a-real-hash',
        verifiedAt: new Date(),
      },
    })
    await recordActivity(tx, {
      actor: { kind: 'LOCAL_PROVISIONER' },
      action: 'ADMIN_ROLE_GRANTED',
      resourceType: 'CUSTOMER',
      resourceId: customer.id,
      summary: { previousRole: 'CUSTOMER', newRole: 'ADMIN' },
    })
    await tx.$executeRawUnsafe('SAVEPOINT activity_guard')
    await expect(
      tx.adminActivity.deleteMany({ where: { resourceId: customer.id } }),
    ).rejects.toThrow()
    await tx.$executeRawUnsafe('ROLLBACK TO SAVEPOINT activity_guard')
    expect(
      await tx.adminActivity.count({ where: { resourceId: customer.id } }),
    ).toBe(1)
  }))

it('serializes concurrent login with provisioning', async () => {
  const password = 'A sufficiently long password'
  const customer = await db.customer.create({
    data: {
      email: `${randomUUID()}@example.test`,
      firstName: 'Test',
      passwordHash: await hashPassword(password),
      verifiedAt: new Date(),
    },
  })
  let release!: () => void, locked!: () => void, loginStarted!: () => void
  const loginReady = new Promise<void>((resolve) => {
    loginStarted = resolve
  })
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  const ready = new Promise<void>((resolve) => {
    locked = resolve
  })
  const wrapped = new Proxy(db, {
    get(target, key, receiver) {
      if (key === '$transaction')
        return (fn: (tx: Prisma.TransactionClient) => unknown) =>
          db.$transaction(async (tx) =>
            fn(
              new Proxy(tx, {
                get(inner, property, innerReceiver) {
                  if (property === 'customerSession')
                    return new Proxy(inner.customerSession, {
                      get(model, method, modelReceiver) {
                        if (method === 'deleteMany')
                          return async (
                            ...args: Parameters<typeof model.deleteMany>
                          ) => {
                            locked()
                            await gate
                            return model.deleteMany(...args)
                          }
                        return Reflect.get(model, method, modelReceiver)
                      },
                    })
                  return Reflect.get(inner, property, innerReceiver)
                },
              }),
            ),
          )
      return Reflect.get(target, key, receiver)
    },
  })
  try {
    const provision = setLocalAdminRole(wrapped, customer.email, 'ADMIN')
    await ready
    const loginDb = new Proxy(db, {
      get(target, key, receiver) {
        if (key === '$transaction')
          return (fn: (tx: Prisma.TransactionClient) => unknown) =>
            db.$transaction(async (tx) =>
              fn(
                new Proxy(tx, {
                  get(inner, property, innerReceiver) {
                    if (property === '$queryRaw')
                      return (...args: Parameters<typeof tx.$queryRaw>) => {
                        loginStarted()
                        return tx.$queryRaw(...args)
                      }
                    return Reflect.get(inner, property, innerReceiver)
                  },
                }),
              ),
            )
        return Reflect.get(target, key, receiver)
      },
    })
    const app = createApp(loginDb, {
      baseUrl: 'http://localhost:5173',
      mailer: { async send() {} },
    })
    const agent = request.agent(app)
    const csrf = (await agent.get('/api/auth/csrf')).body.csrfToken as string
    const login = agent
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .set('X-CSRF-Token', csrf)
      .send({ email: customer.email, password })
      .then((response) => response)
    await loginReady
    release()
    expect(await provision).toBe('changed')
    expect((await login).status).toBe(200)
    expect((await agent.get('/api/auth/admin/activity')).status).toBe(200)
  } finally {
    release()
    await db.customer.delete({ where: { id: customer.id } })
  }
})

it('rechecks authorization after a role change races the snapshot', async () => {
  const customer = await db.customer.create({
    data: {
      email: `${randomUUID()}@example.test`,
      firstName: 'Test',
      passwordHash: 'unused',
      verifiedAt: new Date(),
      role: 'ADMIN',
    },
  })
  try {
    const session = await db.customerSession.create({
      data: {
        customerId: customer.id,
        tokenHash: digest(opaqueToken()),
        csrfHash: digest(opaqueToken()),
        expiresAt: new Date(Date.now() + 60000),
        idleExpiresAt: new Date(Date.now() + 60000),
      },
    })
    let raced = false
    const wrapped = new Proxy(db, {
      get(target, key, receiver) {
        if (key === '$transaction')
          return (
            fn: (tx: Prisma.TransactionClient) => unknown,
            options: object,
          ) =>
            db.$transaction(
              async (tx) =>
                fn(
                  new Proxy(tx, {
                    get(inner, property, innerReceiver) {
                      if (property === '$queryRaw')
                        return async (
                          ...args: Parameters<typeof tx.$queryRaw>
                        ) => {
                          if (!raced) {
                            raced = true
                            await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${customer.id}`
                            await setLocalAdminRole(
                              db,
                              customer.email,
                              'CUSTOMER',
                            )
                          }
                          return tx.$queryRaw(...args)
                        }
                      return Reflect.get(inner, property, innerReceiver)
                    },
                  }),
                ),
              options,
            )
        return Reflect.get(target, key, receiver)
      },
    })
    expect((await listActivity(wrapped, session, 1, 20)).status).toBe(401)
  } finally {
    await db.customer.delete({ where: { id: customer.id } })
  }
})

it('reads activity and count from the same snapshot when another role changes', async () => {
  const admin = await db.customer.create({
    data: {
      email: `${randomUUID()}@example.test`,
      firstName: 'Test',
      passwordHash: 'unused',
      verifiedAt: new Date(),
      role: 'ADMIN',
    },
  })
  const other = await db.customer.create({
    data: {
      email: `${randomUUID()}@example.test`,
      firstName: 'Test',
      passwordHash: 'unused',
      verifiedAt: new Date(),
    },
  })
  try {
    const session = await db.customerSession.create({
      data: {
        customerId: admin.id,
        tokenHash: digest(opaqueToken()),
        csrfHash: digest(opaqueToken()),
        expiresAt: new Date(Date.now() + 60000),
        idleExpiresAt: new Date(Date.now() + 60000),
      },
    })
    const before = await db.adminActivity.count({
      where: { resourceType: 'CUSTOMER' },
    })
    const wrapped = new Proxy(db, {
      get(target, key, receiver) {
        if (key === '$transaction')
          return (
            fn: (tx: Prisma.TransactionClient) => unknown,
            options: object,
          ) =>
            db.$transaction(
              async (tx) =>
                fn(
                  new Proxy(tx, {
                    get(inner, property, innerReceiver) {
                      if (property === 'adminActivity')
                        return new Proxy(inner.adminActivity, {
                          get(model, method, modelReceiver) {
                            if (method === 'findMany')
                              return async (
                                ...args: Parameters<typeof model.findMany>
                              ) => {
                                const rows = await model.findMany(...args)
                                await setLocalAdminRole(
                                  db,
                                  other.email,
                                  'ADMIN',
                                )
                                return rows
                              }
                            return Reflect.get(model, method, modelReceiver)
                          },
                        })
                      return Reflect.get(inner, property, innerReceiver)
                    },
                  }),
                ),
              options,
            )
        return Reflect.get(target, key, receiver)
      },
    })
    const result = await listActivity(wrapped, session, 1, 50)
    expect(result.status).toBe(200)
    if (result.status === 200) {
      expect(result.pagination.total).toBe(before)
      expect(result.data).toHaveLength(Math.min(before, 50))
      expect(result.pagination.totalPages).toBe(Math.ceil(before / 50))
    }
    expect(
      await db.adminActivity.count({ where: { resourceType: 'CUSTOMER' } }),
    ).toBe(before + 1)
  } finally {
    await db.customer.deleteMany({
      where: { id: { in: [admin.id, other.id] } },
    })
  }
})

it('calculates Manila day totals, excludes cancelled orders, and rejects unauthorized dashboard access', async () =>
  isolated(async (tx, client) => {
    const admin = await tx.customer.create({
      data: {
        email: `${randomUUID()}@example.test`,
        firstName: 'Admin',
        passwordHash: 'unused',
        verifiedAt: new Date(),
        role: 'ADMIN',
      },
    })
    const customer = await tx.customer.create({
      data: {
        email: `${randomUUID()}@example.test`,
        firstName: 'Customer',
        passwordHash: 'unused',
        verifiedAt: new Date(),
      },
    })
    const token = opaqueToken(),
      customerToken = opaqueToken(),
      expiry = new Date(Date.now() + 60000)
    for (const [owner, value] of [
      [admin, token],
      [customer, customerToken],
    ] as const)
      await tx.customerSession.create({
        data: {
          customerId: owner.id,
          tokenHash: digest(value),
          csrfHash: digest(opaqueToken()),
          expiresAt: expiry,
          idleExpiresAt: expiry,
        },
      })
    for (const [timestamp, status, total] of [
      ['2026-01-01T15:59:59.000Z', 'CONFIRMED', 999],
      ['2026-01-01T16:00:00.000Z', 'CONFIRMED', 10001],
      ['2026-01-02T15:59:59.000Z', 'SHIPPED', 20000],
      ['2026-01-02T08:00:00.000Z', 'CANCELLED', 99999],
      ['2026-01-02T16:00:00.000Z', 'CONFIRMED', 999],
    ] as const)
      await tx.order.create({
        data: {
          customerId: customer.id,
          reference: randomUUID(),
          idempotencyKey: randomUUID(),
          requestHash: 'fixture',
          fullName: 'Synthetic',
          email: 'synthetic@example.test',
          mobile: '0',
          street: 'Test',
          barangay: 'Test',
          city: 'Test',
          region: 'Test',
          postalCode: '0000',
          subtotal: total,
          discountAmount: 0,
          shipping: 0,
          total,
          status,
          createdAt: new Date(timestamp),
        },
      })
    const lowBefore = await tx.inventory.count({
      where: {
        quantity: { gte: 1, lte: 5 },
        variant: { active: true, product: { status: 'ACTIVE' } },
      },
    })
    const zeroBefore = await tx.inventory.count({
      where: {
        quantity: 0,
        variant: { active: true, product: { status: 'ACTIVE' } },
      },
    })
    const suffix = randomUUID()
    const category = await tx.category.create({
      data: { name: 'Test', slug: suffix },
    })
    const productType = await tx.productType.create({
      data: { name: 'Test', slug: suffix },
    })
    const color = await tx.color.create({
      data: { name: 'Test', slug: suffix, hex: '#000000' },
    })
    const size = await tx.size.create({ data: { name: 'Test', code: suffix } })
    for (const quantity of [0, 1, 5, 6]) {
      const product = await tx.product.create({
        data: {
          name: `Test ${quantity}`,
          slug: `${suffix}-${quantity}`,
          description: '',
          materials: '',
          careInstructions: '',
          price: 100,
          status: 'ACTIVE',
          categoryId: category.id,
          productTypeId: productType.id,
        },
      })
      await tx.productVariant.create({
        data: {
          sku: `${suffix}-${quantity}`,
          productId: product.id,
          colorId: color.id,
          sizeId: size.id,
          inventory: { create: { quantity } },
        },
      })
    }
    const app = createApp(client, {
      baseUrl: 'http://localhost:5173',
      mailer: { async send() {} },
    })
    const path = '/api/auth/admin/dashboard?from=2026-01-02&to=2026-01-02'
    expect((await request(app).get(path)).status).toBe(401)
    expect(
      (
        await request(app)
          .get(path)
          .set('Cookie', `formlane_session=${customerToken}`)
      ).status,
    ).toBe(403)
    const preset = await request(app)
      .get('/api/auth/admin/dashboard?preset=30')
      .set('Cookie', `formlane_session=${token}`)
    expect(preset.status).toBe(200)
    expect(preset.body.daily).toHaveLength(30)
    const result = await request(app)
      .get(path)
      .set('Cookie', `formlane_session=${token}`)
    expect(result.status).toBe(200)
    expect(result.body.totals).toMatchObject({
      sales: '30001',
      count: 2,
      average: '15001',
    })
    expect(result.body.totals.lowStockCount).toBe(lowBefore + 2)
    expect(result.body.totals.outOfStockCount).toBe(zeroBefore + 1)
    expect(result.body.daily).toEqual([{ date: '2026-01-02', sales: '30001' }])
    expect(result.body.recent).toHaveLength(3)
    const empty = await request(app)
      .get('/api/auth/admin/dashboard?from=2025-01-01&to=2025-01-01')
      .set('Cookie', `formlane_session=${token}`)
    expect(empty.body.totals).toMatchObject({
      sales: '0',
      count: 0,
      average: '0',
    })
    expect(empty.body.totals.lowStockCount).toBe(
      result.body.totals.lowStockCount,
    )
    expect(empty.body.totals.outOfStockCount).toBe(
      result.body.totals.outOfStockCount,
    )
    expect(empty.body.daily).toEqual([{ date: '2025-01-01', sales: '0' }])
    for (const query of [
      'from=2026-02-30&to=2026-03-01',
      'from=2025-01-01&to=2026-01-02',
      'from=2026-01-02',
      'from=2026-01-03&to=2026-01-02',
      'preset=30&from=2026-01-02&to=2026-01-02',
      'preset=7&from=2026-01-02&to=2026-01-02',
    ])
      expect(
        (
          await request(app)
            .get(`/api/auth/admin/dashboard?${query}`)
            .set('Cookie', `formlane_session=${token}`)
        ).status,
      ).toBe(400)
    await setLocalAdminRole(client, admin.email, 'CUSTOMER')
    expect(
      (await request(app).get(path).set('Cookie', `formlane_session=${token}`))
        .status,
    ).toBe(401)
  }))

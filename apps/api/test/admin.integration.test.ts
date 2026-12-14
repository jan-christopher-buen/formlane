import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it } from 'vitest'
import { PrismaClient, type Prisma } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { digest, opaqueToken } from '../src/auth/security.js'
import { recordActivity, setLocalAdminRole } from '../src/admin/activity.js'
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
        if (identity[0]?.name !== 'formlane_test')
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
      { timeout: 30000 },
    )
  } catch (error) {
    if (error !== rollback) throw error
  }
}
afterAll(async () => db.$disconnect())

describe('administrator foundation', () => {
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

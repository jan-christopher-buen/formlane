import { Prisma, type PrismaClient, type CustomerRole } from '@prisma/client'
import { z } from 'zod'
import { authorizeAdmin } from './authorization.js'

type Transaction = Prisma.TransactionClient
export type Activity = {
  actor: { kind: 'ADMIN'; id: string } | { kind: 'LOCAL_PROVISIONER' }
  action: 'ADMIN_ROLE_GRANTED' | 'ADMIN_ROLE_REVOKED'
  resourceType: 'CUSTOMER'
  resourceId: string
  summary: { previousRole: CustomerRole; newRole: CustomerRole }
}

const activitySchema = z
  .object({
    actor: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('ADMIN'), id: z.string().cuid() }).strict(),
      z.object({ kind: z.literal('LOCAL_PROVISIONER') }).strict(),
    ]),
    action: z.enum(['ADMIN_ROLE_GRANTED', 'ADMIN_ROLE_REVOKED']),
    resourceType: z.literal('CUSTOMER'),
    resourceId: z.string().cuid(),
    summary: z
      .object({
        previousRole: z.enum(['CUSTOMER', 'ADMIN']),
        newRole: z.enum(['CUSTOMER', 'ADMIN']),
      })
      .strict(),
  })
  .strict()

/** Only explicitly enumerated, non-sensitive fields can enter the audit record. */
export async function recordActivity(tx: Transaction, event: Activity) {
  event = activitySchema.parse(event)
  await tx.adminActivity.create({
    data: {
      actorKind: event.actor.kind,
      actorId: event.actor.kind === 'ADMIN' ? event.actor.id : null,
      action: event.action,
      resourceType: event.resourceType,
      resourceId: event.resourceId,
      summary: {
        previousRole: event.summary.previousRole,
        newRole: event.summary.newRole,
      },
    },
  })
}

export async function setLocalAdminRole(
  db: PrismaClient,
  email: string,
  role: CustomerRole,
) {
  return db.$transaction(async (tx) => {
    const found = await tx.customer.findUnique({
      where: { email },
      select: { id: true },
    })
    if (!found) return 'not-found' as const
    await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${found.id} FOR UPDATE`
    const customer = await tx.customer.findUnique({
      where: { id: found.id },
      select: { role: true, verifiedAt: true },
    })
    if (!customer?.verifiedAt) return 'not-found' as const
    if (customer.role === role) return 'unchanged' as const
    await tx.customer.update({ where: { id: found.id }, data: { role } })
    await tx.customerSession.deleteMany({ where: { customerId: found.id } })
    await recordActivity(tx, {
      actor: { kind: 'LOCAL_PROVISIONER' },
      action: role === 'ADMIN' ? 'ADMIN_ROLE_GRANTED' : 'ADMIN_ROLE_REVOKED',
      resourceType: 'CUSTOMER',
      resourceId: found.id,
      summary: { previousRole: customer.role, newRole: role },
    })
    return 'changed' as const
  })
}

export async function listActivity(
  db: PrismaClient,
  session: { id: string; customerId: string },
  page: number,
  limit: number,
) {
  // A concurrent role change can invalidate a repeatable-read row lock.
  // Retry the entire authorization and read against a fresh snapshot.
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.$transaction(
        async (tx) => {
          const status = await authorizeAdmin(tx, session)
          if (status !== 200) return { status }
          const data = await tx.adminActivity.findMany({
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
            skip: (page - 1) * limit,
            take: limit,
          })
          const total = await tx.adminActivity.count()
          return {
            status: 200 as const,
            data,
            pagination: {
              page,
              limit,
              total,
              totalPages: Math.ceil(total / limit),
            },
          }
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
      )
    } catch (error) {
      const adapter =
        error instanceof Prisma.PrismaClientKnownRequestError
          ? (error.meta?.driverAdapterError as
              { cause?: { originalCode?: string } } | undefined)
          : undefined
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        (error.code !== 'P2034' &&
          !(
            error.code === 'P2010' && adapter?.cause?.originalCode === '40001'
          )) ||
        attempt >= 2
      )
        throw error
    }
  }
}

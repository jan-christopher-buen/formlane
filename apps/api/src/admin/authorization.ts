import { Prisma, type PrismaClient } from '@prisma/client'

/** Lock customer before session, matching login and role provisioning. */
export async function authorizeAdmin(
  tx: Prisma.TransactionClient,
  session: { id: string; customerId: string },
): Promise<200 | 401 | 403> {
  await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${session.customerId} FOR UPDATE`
  await tx.$queryRaw`SELECT id FROM "CustomerSession" WHERE id = ${session.id} FOR UPDATE`
  const now = new Date()
  const current = await tx.customerSession.findFirst({
    where: {
      id: session.id,
      customerId: session.customerId,
      expiresAt: { gt: now },
      idleExpiresAt: { gt: now },
    },
    select: { customer: { select: { role: true, verifiedAt: true } } },
  })
  if (!current?.customer.verifiedAt) return 401
  return current.customer.role === 'ADMIN' ? 200 : 403
}

/** Run all reads against one snapshot and retry serialization conflicts from row locks. */
export async function withAdminSnapshot<T>(
  db: PrismaClient,
  session: { id: string; customerId: string },
  read: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.$transaction(
        async (tx) => {
          const status = await authorizeAdmin(tx, session)
          if (status !== 200) return { status }
          return { status: 200 as const, ...(await read(tx)) }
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

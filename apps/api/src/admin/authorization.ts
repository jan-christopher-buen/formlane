import type { Prisma } from '@prisma/client'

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

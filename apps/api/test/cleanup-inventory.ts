import type { PrismaClient } from '@prisma/client'

// Only call for test-owned variants on a guarded disposable database. The
// transaction-local setting cannot disable protection for other connections.
export async function removeFixtureMovements(
  db: PrismaClient,
  variantIds: string[],
  actorId?: string,
) {
  if (!variantIds.length) return
  await db.$transaction(async (tx) => {
    const identity = await tx.$queryRaw<
      Array<{ name: string }>
    >`SELECT current_database() AS name`
    if (identity[0]?.name !== 'formlane_test')
      throw new Error('Unexpected test database')
    await tx.$executeRaw`SET LOCAL session_replication_role = replica`
    await tx.inventoryMovement.deleteMany({
      where: { inventory: { variantId: { in: variantIds } } },
    })
    if (actorId) await tx.adminActivity.deleteMany({ where: { actorId } })
  })
}

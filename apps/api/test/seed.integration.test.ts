import { afterAll, beforeAll, expect, it } from 'vitest'
import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { requireTestDatabaseUrl } from '../src/test-database-url.js'
import { seedCatalogInTransaction } from '../scripts/seed-data.js'

const url = requireTestDatabaseUrl(
  process.env.TEST_DATABASE_URL,
  process.env.DATABASE_URL,
)
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
})
beforeAll(async () => {
  const rows = await db.$queryRaw<
    Array<{ name: string }>
  >`SELECT current_database() AS name`
  if (
    rows[0]?.name !== new URL(process.env.TEST_DATABASE_URL!).pathname.slice(1)
  )
    throw new Error('Unexpected test database identity')
})
afterAll(() => db.$disconnect())
it('seeds repeatedly without overwriting existing catalog content or inventory', async () => {
  const rollback = new Error('intentional test rollback')
  try {
    await db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(675224298)`
        const occupied = await tx.product.count({
          where: { id: 'seed-product-cotton-shirt' },
        })
        if (occupied)
          throw new Error('Seed fixture identifiers are already in use')
        const sentinel = `seed-similar-${randomUUID()}`
        await tx.color.create({
          data: {
            id: sentinel,
            slug: sentinel,
            name: 'Unrelated',
            hex: '#123456',
          },
        })
        await seedCatalogInTransaction(tx)
        await tx.product.update({
          where: { id: 'seed-product-cotton-shirt' },
          data: { description: 'Outdated' },
        })
        const variant = await tx.productVariant.findFirstOrThrow({
          where: { productId: 'seed-product-cotton-shirt' },
          select: { id: true },
        })
        await tx.inventory.update({
          where: { variantId: variant.id },
          data: { quantity: 37 },
        })
        await seedCatalogInTransaction(tx)
        const stock = await tx.inventory.findUniqueOrThrow({
          where: { variantId: variant.id },
        })
        const opening = await tx.inventoryMovement.findMany({
          where: { inventoryId: stock.id, reason: 'OPENING_BALANCE' },
        })
        expect(opening).toHaveLength(1)
        expect(opening[0]?.resultingVersion).toBe(1)
        expect(opening[0]?.quantityAfter).not.toBe(37)
        expect(
          (
            await tx.product.findUniqueOrThrow({
              where: { id: 'seed-product-cotton-shirt' },
            })
          ).description,
        ).toBe('Outdated')
        expect(
          (
            await tx.inventory.findUniqueOrThrow({
              where: { variantId: variant.id },
            })
          ).quantity,
        ).toBe(37)
        expect(
          await tx.color.findUnique({ where: { id: sentinel } }),
        ).not.toBeNull()
        expect(
          await tx.product.count({
            where: { id: { startsWith: 'seed-product-' } },
          }),
        ).toBe(24)
        expect(
          await tx.productVariant.count({
            where: { id: { startsWith: 'seed-variant-' } },
          }),
        ).toBe(124)
        throw rollback
      },
      { timeout: 30000 },
    )
  } catch (error) {
    if (error !== rollback) throw error
    return
  }
  throw new Error('Seed fixture transaction unexpectedly committed')
}, 30000)

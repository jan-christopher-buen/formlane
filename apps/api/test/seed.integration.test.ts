import { afterAll, beforeAll, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { requireTestDatabaseUrl } from '../src/test-database-url.js'
import { seedCatalog } from '../scripts/seed-data.js'

const url = requireTestDatabaseUrl(
  process.env.TEST_DATABASE_URL,
  process.env.DATABASE_URL,
)
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
})
let created = false
beforeAll(async () => {
  const rows = await db.$queryRaw<
    Array<{ name: string }>
  >`SELECT current_database() AS name`
  if (rows[0]?.name !== 'formlane_test')
    throw new Error('Unexpected test database identity')
  const prefix = { startsWith: 'seed-' }
  const counts = await Promise.all([
    db.category.count({ where: { id: prefix } }),
    db.productType.count({ where: { id: prefix } }),
    db.product.count({ where: { id: prefix } }),
    db.productVariant.count({ where: { id: prefix } }),
    db.color.count({ where: { id: prefix } }),
    db.size.count({ where: { id: prefix } }),
    db.inventory.count({ where: { id: prefix } }),
    db.productImage.count({ where: { id: prefix } }),
  ])
  if (counts.some(Boolean))
    throw new Error('Seed fixture namespace is already in use')
})
afterAll(async () => {
  try {
    if (created)
      await db.$transaction(async (tx) => {
        const prefix = { startsWith: 'seed-' }
        await tx.product.deleteMany({ where: { id: prefix } })
        await tx.category.deleteMany({ where: { id: prefix } })
        await tx.productType.deleteMany({ where: { id: prefix } })
        await tx.color.deleteMany({ where: { id: prefix } })
        await tx.size.deleteMany({ where: { id: prefix } })
      })
  } finally {
    await db.$disconnect()
  }
})
it('seeds repeatedly without creating duplicates', async () => {
  await seedCatalog(db)
  created = true
  await seedCatalog(db)
  expect(
    await db.product.count({ where: { id: { startsWith: 'seed-product-' } } }),
  ).toBe(24)
  expect(
    await db.productVariant.count({
      where: { id: { startsWith: 'seed-variant-' } },
    }),
  ).toBe(124)
})

import { afterAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { requireTestDatabaseUrl } from '../src/test-database-url.js'

const url = requireTestDatabaseUrl(
  process.env.TEST_DATABASE_URL,
  process.env.DATABASE_URL,
)
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
})
afterAll(() => prisma.$disconnect())
describe('database connectivity', () => {
  it('connects to the isolated test database', async () => {
    const result = await prisma.$queryRaw<
      Array<{ value: number }>
    >`SELECT 1 AS value`
    expect(result[0]?.value).toBe(1)
  })
})

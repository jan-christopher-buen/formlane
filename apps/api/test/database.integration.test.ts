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
      Array<{ database: string }>
    >`SELECT current_database() AS database`
    expect(result[0]?.database).toBe(
      new URL(process.env.TEST_DATABASE_URL!).pathname.slice(1),
    )
  })
})

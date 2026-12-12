import { afterAll, describe, expect, it } from 'vitest'
import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'

const url = process.env.TEST_DATABASE_URL
if (!url) throw new Error('TEST_DATABASE_URL is required for integration tests')
const parsed = new URL(url)
if (
  !['postgres:', 'postgresql:'].includes(parsed.protocol) ||
  parsed.pathname !== '/formlane_test' ||
  url === process.env.DATABASE_URL
) {
  throw new Error(
    'Integration tests require a separate database named formlane_test',
  )
}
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

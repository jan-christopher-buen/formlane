import 'dotenv/config'
import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { seedCatalog } from './seed-data.js'

const url = process.env.DATABASE_URL
if (!url || process.env.NODE_ENV === 'production')
  throw new Error('Seed requires a local development database')
let parsed: URL
try {
  parsed = new URL(url)
} catch {
  throw new Error('Seed requires a valid local development database URL')
}
if (
  !['postgres:', 'postgresql:'].includes(parsed.protocol) ||
  !['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname) ||
  !['/formlane_dev', '/formlane'].includes(parsed.pathname) ||
  [...parsed.searchParams.keys()].some((k) => k !== 'schema') ||
  parsed.searchParams.getAll('schema').length > 1 ||
  parsed.hash
)
  throw new Error('Seed requires a local development database')
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url }),
})
try {
  const rows = await db.$queryRaw<
    Array<{ name: string }>
  >`SELECT current_database() AS name`
  if (rows[0]?.name !== parsed.pathname.slice(1))
    throw new Error('Unexpected development database identity')
  await seedCatalog(db)
  console.log('Seeded 24 products and 124 variants')
} finally {
  await db.$disconnect()
}

import 'dotenv/config'
import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { seedCatalog } from './seed-data.js'
import { requireDevelopmentDatabaseUrl } from '../src/test-database-url.js'

const url = requireDevelopmentDatabaseUrl(
  process.env.DATABASE_URL,
  process.env.NODE_ENV,
)
const parsed = new URL(url)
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
  await db.discount.upsert({
    where: { code: 'WELCOME10' },
    create: { code: 'WELCOME10', percent: 10 },
    update: {},
  })
  console.log('Seeded 24 products and 124 variants')
} finally {
  await db.$disconnect()
}

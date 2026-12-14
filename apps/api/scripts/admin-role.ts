import 'dotenv/config'
import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { emailSchema } from '../src/auth/security.js'
import { setLocalAdminRole } from '../src/admin/activity.js'
import { requireDevelopmentDatabaseUrl } from '../src/test-database-url.js'

const operation = process.argv[2]
if (
  !stdin.isTTY ||
  !stdout.isTTY ||
  process.argv.length !== 3 ||
  !['grant', 'revoke'].includes(operation ?? '')
)
  throw new Error(
    'Run interactively with exactly one operation: grant or revoke',
  )
const url = requireDevelopmentDatabaseUrl(
  process.env.DATABASE_URL,
  process.env.NODE_ENV,
)
const terminal = createInterface({ input: stdin, output: stdout })
try {
  const parsed = emailSchema.safeParse(
    await terminal.question('Verified customer email: '),
  )
  if (!parsed.success) throw new Error('Invalid email address')
  const confirmation = await terminal.question(`Type ${operation} to confirm: `)
  if (confirmation !== operation) throw new Error('No changes made')
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  })
  try {
    const rows = await db.$queryRaw<
      Array<{ name: string }>
    >`SELECT current_database() AS name`
    if (rows[0]?.name !== new URL(url).pathname.slice(1))
      throw new Error('Unexpected database identity')
    const result = await setLocalAdminRole(
      db,
      parsed.data,
      operation === 'grant' ? 'ADMIN' : 'CUSTOMER',
    )
    if (result === 'not-found') throw new Error('Verified customer not found')
    console.log(
      result === 'changed'
        ? 'Role updated.'
        : 'Role already set; no changes made.',
    )
  } finally {
    await db.$disconnect()
  }
} finally {
  terminal.close()
}

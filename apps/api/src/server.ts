import { createApp } from './app.js'
import { config } from './config.js'
import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: config.DATABASE_URL }),
})
const server = createApp(prisma).listen(config.PORT, config.HOST, () =>
  console.log(`API listening on port ${config.PORT}`),
)
let stopping = false
async function shutdown() {
  if (stopping) return
  stopping = true
  const timeout = setTimeout(() => process.exit(1), 10000).unref()
  server.close(async () => {
    try {
      await prisma.$disconnect()
      clearTimeout(timeout)
      process.exit(0)
    } catch {
      process.exit(1)
    }
  })
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)

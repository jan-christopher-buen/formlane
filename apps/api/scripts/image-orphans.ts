import 'dotenv/config'
import { readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'

// Report only: do not race in-flight uploads or delete historical references.
const raw = process.env.DATABASE_URL
if (!raw) throw new Error('DATABASE_URL is required')
const url = new URL(raw)
if (
  !['localhost', '127.0.0.1', '::1'].includes(url.hostname) ||
  !['formlane', 'formlane_dev'].includes(url.pathname.slice(1)) ||
  process.env.NODE_ENV === 'production'
)
  throw new Error('Requires a dedicated local development database')
const root = resolve(
  process.env.IMAGE_STORAGE_ROOT ||
    join(homedir(), '.local', 'share', 'formlane', 'images'),
)
const db = new PrismaClient({
  adapter: new PrismaPg({ connectionString: raw }),
})
try {
  const [images, orders] = await Promise.all([
    db.productImage.findMany({ select: { path: true } }),
    db.orderItem.findMany({ select: { imagePath: true } }),
  ])
  const refs = new Set(
    [...images.map((x) => x.path), ...orders.map((x) => x.imagePath)].flatMap(
      (path) =>
        path?.match(/\/api\/product-images\/([a-f0-9]{48})\//)?.[1] ?? [],
    ),
  )
  const names = await readdir(root, { withFileTypes: true }).catch(
    (error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return []
      throw error
    },
  )
  const cutoff = Date.now() - 24 * 60 * 60 * 1000
  for (const item of names)
    if (
      item.isDirectory() &&
      /^[a-f0-9]{48}$/.test(item.name) &&
      !refs.has(item.name)
    ) {
      const info = await stat(join(root, item.name))
      if (info.mtimeMs < cutoff) console.log(item.name)
    }
} finally {
  await db.$disconnect()
}

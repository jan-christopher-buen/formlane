import { Router, type Request } from 'express'
import type { PrismaClient } from '@prisma/client'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { digest } from '../auth/security.js'
import { authorizeAdmin } from '../admin/authorization.js'
import { LocalImageStorage } from './storage.js'
import type { ImageWidth } from './process.js'

function sessionToken(req: Request) {
  const part = (req.headers.cookie ?? '')
    .split(';')
    .map((x) => x.trim())
    .find((x) => x.startsWith('formlane_session='))
  try {
    const token = decodeURIComponent(
      part?.slice('formlane_session='.length) ?? '',
    )
    return /^[\w-]{43}$/.test(token) ? token : null
  } catch {
    return null
  }
}
export function imageDelivery(db: PrismaClient) {
  const router = Router()
  router.get('/product-images/:key/:file', async (req, res) => {
    res.set('Cache-Control', 'private, no-store')
    const { key, file } = req.params
    if (!/^[a-f0-9]{48}$/.test(key) || !/^(400|800|1600)\.webp$/.test(file)) {
      res.status(404).end()
      return
    }
    const path = `/api/product-images/${key}/1600.webp`
    const visible = await db.productImage.findFirst({
      where: {
        path,
        product: {
          status: 'ACTIVE',
          publishedAt: { lte: new Date() },
          category: { active: true },
          variants: { some: { active: true } },
        },
      },
      select: { id: true },
    })
    if (!visible) {
      const token = sessionToken(req)
      if (!token) {
        res.status(404).end()
        return
      }
      const now = new Date()
      const session = await db.customerSession.findFirst({
        where: {
          tokenHash: digest(token),
          expiresAt: { gt: now },
          idleExpiresAt: { gt: now },
        },
        select: { id: true, customerId: true },
      })
      if (
        !session ||
        (req.get('x-formlane-account') &&
          req.get('x-formlane-account') !== session.customerId)
      ) {
        res.status(404).end()
        return
      }
      const allowed = await db.$transaction(async (tx) => {
        const status = await authorizeAdmin(tx, session)
        if (status === 401) return false
        if (
          status === 200 &&
          (await tx.productImage.count({ where: { path } }))
        )
          return true
        return Boolean(
          await tx.orderItem.findFirst({
            where: {
              imagePath: path,
              order: { customerId: session.customerId },
            },
            select: { id: true },
          }),
        )
      })
      if (!allowed) {
        res.status(404).end()
        return
      }
    }
    const storage = new LocalImageStorage(
      process.env.IMAGE_STORAGE_ROOT ||
        join(homedir(), '.local', 'share', 'formlane', 'images'),
    )
    try {
      const data = await storage.read(
        key,
        Number(file.slice(0, -5)) as ImageWidth,
      )
      res.type('image/webp').set('X-Content-Type-Options', 'nosniff').send(data)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        res.status(404).end()
        return
      }
      throw error
    }
  })
  return router
}

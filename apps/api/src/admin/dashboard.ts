import type { PrismaClient } from '@prisma/client'
import { withAdminSnapshot } from './authorization.js'

const dayMs = 86400000
const datePattern = /^\d{4}-\d{2}-\d{2}$/
function parseDay(value: string) {
  if (!datePattern.test(value)) return null
  const date = new Date(`${value}T00:00:00.000Z`)
  return Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
    ? null
    : date
}
export function dashboardRange(
  from?: string,
  to?: string,
  now = new Date(),
  preset?: '7' | '30',
) {
  if (preset && (from !== undefined || to !== undefined)) return null
  const today = new Date(now.getTime() + 8 * 3600000).toISOString().slice(0, 10)
  const end = to ?? today
  const endDay = parseDay(end)
  if (!endDay || !!from !== !!to) return null
  const start =
    from ??
    new Date(endDay.getTime() - (preset === '30' ? 29 : 6) * dayMs)
      .toISOString()
      .slice(0, 10)
  const startDay = parseDay(start)
  if (
    !startDay ||
    startDay > endDay ||
    endDay.getTime() - startDay.getTime() >= 366 * dayMs
  )
    return null
  return {
    from: start,
    to: end,
    start: new Date(startDay.getTime() - 8 * 3600000),
    end: new Date(endDay.getTime() + dayMs - 8 * 3600000),
    days: Math.round((endDay.getTime() - startDay.getTime()) / dayMs) + 1,
  }
}
export async function dashboard(
  db: PrismaClient,
  session: { id: string; customerId: string },
  range: NonNullable<ReturnType<typeof dashboardRange>>,
) {
  return withAdminSnapshot(db, session, async (tx) => {
    const identity = await tx.customer.findUniqueOrThrow({
      where: { id: session.customerId },
      select: { id: true, firstName: true },
    })
    const totals = await tx.$queryRaw<
      Array<{ sales: string; count: number; average: string }>
    >`SELECT COALESCE(SUM(total), 0)::text AS sales, COUNT(*)::int AS count, COALESCE(ROUND(AVG(total)), 0)::text AS average FROM "Order" WHERE "createdAt" >= ${range.start} AND "createdAt" < ${range.end} AND status <> 'CANCELLED'`
    const days = await tx.$queryRaw<
      Array<{ day: string; sales: string }>
    >`SELECT to_char("createdAt" + interval '8 hours', 'YYYY-MM-DD') AS day, SUM(total)::text AS sales FROM "Order" WHERE "createdAt" >= ${range.start} AND "createdAt" < ${range.end} AND status <> 'CANCELLED' GROUP BY 1 ORDER BY 1`
    const inventoryWhere = {
      quantity: { gte: 1, lte: 5 },
      variant: { active: true, product: { status: 'ACTIVE' as const } },
    }
    const lowStockCount = await tx.inventory.count({ where: inventoryWhere })
    const outOfStockCount = await tx.inventory.count({
      where: { ...inventoryWhere, quantity: 0 },
    })
    const stock = await tx.inventory.findMany({
      where: inventoryWhere,
      orderBy: [{ quantity: 'asc' }, { variantId: 'asc' }],
      take: 5,
      select: {
        quantity: true,
        variant: {
          select: {
            id: true,
            color: { select: { name: true } },
            size: { select: { name: true } },
            product: {
              select: {
                name: true,
                images: {
                  orderBy: [{ displayOrder: 'asc' }, { id: 'asc' }],
                  take: 1,
                  select: { path: true, alt: true },
                },
              },
            },
          },
        },
      },
    })
    const recent = await tx.order.findMany({
      where: { createdAt: { gte: range.start, lt: range.end } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 5,
      select: {
        id: true,
        reference: true,
        fullName: true,
        status: true,
        total: true,
      },
    })
    const byDay = new Map(days.map((d) => [d.day, d.sales]))
    const daily = Array.from({ length: range.days }, (_, i) => {
      const date = new Date(Date.parse(`${range.from}T00:00:00Z`) + i * dayMs)
        .toISOString()
        .slice(0, 10)
      return { date, sales: byDay.get(date) ?? '0' }
    })
    return {
      identity,
      range: { from: range.from, to: range.to },
      totals: { ...totals[0]!, lowStockCount, outOfStockCount },
      daily,
      stock,
      recent,
    }
  })
}

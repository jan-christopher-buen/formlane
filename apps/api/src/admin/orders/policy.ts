import type { OrderStatus } from '@prisma/client'

const allowed: Record<OrderStatus, readonly OrderStatus[]> = {
  CONFIRMED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['SHIPPED', 'CANCELLED'],
  SHIPPED: ['DELIVERED'],
  DELIVERED: [],
  CANCELLED: [],
}
export function canTransition(from: OrderStatus, to: OrderStatus) {
  return allowed[from].includes(to)
}

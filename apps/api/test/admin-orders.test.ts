import { describe, expect, it } from 'vitest'
import type { OrderStatus } from '@prisma/client'
import { canTransition } from '../src/admin/orders/policy.js'
import { listQuery, transition } from '../src/admin/orders/validation.js'

describe('administrator order validation', () => {
  it('allows only the specified lifecycle transitions', () => {
    const states: OrderStatus[] = [
      'CONFIRMED',
      'PREPARING',
      'SHIPPED',
      'DELIVERED',
      'CANCELLED',
    ]
    const allowed = new Set([
      'CONFIRMED:PREPARING',
      'CONFIRMED:CANCELLED',
      'PREPARING:SHIPPED',
      'PREPARING:CANCELLED',
      'SHIPPED:DELIVERED',
    ])
    for (const from of states)
      for (const to of states)
        expect(canTransition(from, to), `${from} to ${to}`).toBe(
          allowed.has(`${from}:${to}`),
        )
  })
  it('requires a bounded cancellation reason and an idempotency key', () => {
    const body = {
      version: 1,
      status: 'CANCELLED',
      idempotencyKey: 'valid-key-123456789',
    }
    expect(transition.safeParse(body).success).toBe(false)
    expect(
      transition.safeParse({ ...body, reason: '  Customer request  ' }).success,
    ).toBe(true)
    expect(
      transition.safeParse({ ...body, reason: 'x'.repeat(501) }).success,
    ).toBe(false)
    expect(
      transition.safeParse({ ...body, status: 'SHIPPED', reason: 'extra' })
        .success,
    ).toBe(false)
    expect(
      transition.safeParse({
        ...body,
        reason: 'Reason',
        idempotencyKey: 'short',
      }).success,
    ).toBe(false)
  })
  it('validates bounded paired Manila date ranges', () => {
    expect(
      listQuery.safeParse({ from: '2026-12-01', to: '2026-12-31' }).success,
    ).toBe(true)
    expect(listQuery.safeParse({ from: '2026-12-01' }).success).toBe(false)
    expect(listQuery.safeParse({ from: '', to: '' }).success).toBe(false)
    expect(
      listQuery.safeParse({ from: '2026-02-30', to: '2026-03-01' }).success,
    ).toBe(false)
    expect(
      listQuery.safeParse({ from: '2025-01-01', to: '2026-12-01' }).success,
    ).toBe(false)
  })
})

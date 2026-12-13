import { describe, expect, it, vi } from 'vitest'
import {
  createLimiter,
  digest,
  emailSchema,
  hashPassword,
  opaqueToken,
  passwordSchema,
  verifyPassword,
} from '../src/auth/security.js'
import { canonicalGuest, combineShopping } from '../src/auth/reconciliation.js'

describe('authentication primitives', () => {
  it('normalizes email and accepts long Unicode passwords without changing them', async () => {
    expect(emailSchema.parse(' User@Example.COM ')).toBe('user@example.com')
    const password = ' space and λ猫 '.repeat(6)
    expect(passwordSchema.parse(password)).toBe(password)
    expect(passwordSchema.safeParse('short').success).toBe(false)
    const hash = await hashPassword(password)
    expect(hash).toMatch(/^\$argon2id\$/)
    expect(await verifyPassword(hash, password)).toBe(true)
    expect(await verifyPassword(hash, password.trim())).toBe(false)
  })
  it('creates opaque credentials and stores only a one-way digest', () => {
    const token = opaqueToken()
    expect(token).not.toBe(opaqueToken())
    expect(digest(token)).not.toContain(token)
    expect(digest(token)).toHaveLength(64)
  })
  it('limits attempts only within the configured window', () => {
    vi.useFakeTimers()
    try {
      const limit = createLimiter(2, 1000)
      expect([limit('a'), limit('a'), limit('a'), limit('b')]).toEqual([
        true,
        true,
        false,
        true,
      ])
      vi.advanceTimersByTime(1001)
      expect(limit('a')).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })
})
describe('shopping reconciliation', () => {
  it('deduplicates saved products and reports quantity conflicts without reducing quantities', () => {
    const combined = combineShopping(
      { wishlist: ['shirt'], cart: [{ variantId: 'one', quantity: 15 }] },
      {
        wishlist: ['shirt', 'bag'],
        cart: [{ variantId: 'one', quantity: 10 }],
      },
    )
    expect(combined.wishlist).toEqual(['shirt', 'bag'])
    expect(combined.cart).toEqual([{ variantId: 'one', quantity: 25 }])
    expect(combined.conflicts).toHaveLength(1)
  })
  it('canonicalizes ordering for retry identity', () => {
    const a = {
      wishlist: ['b', 'a'],
      cart: [
        { variantId: 'z', quantity: 1 },
        { variantId: 'a', quantity: 2 },
      ],
    }
    const b = {
      wishlist: ['a', 'b'],
      cart: [
        { variantId: 'a', quantity: 2 },
        { variantId: 'z', quantity: 1 },
      ],
    }
    expect(canonicalGuest(a)).toBe(canonicalGuest(b))
  })
})

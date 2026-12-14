import { describe, expect, it } from 'vitest'
import { eligibleDiscount } from '../src/checkout/discount.js'
const now = new Date('2026-12-13T00:00:00Z')
const discount = {
  code: 'WELCOME10',
  percent: 10,
  active: true,
  expiresAt: null as Date | null,
}
describe('discount eligibility', () => {
  it('accepts an active unused discount', () =>
    expect(eligibleDiscount(discount, now, false)).toBe(10))
  it('rejects a previously redeemed discount', () =>
    expect(eligibleDiscount(discount, now, true)).toBeNull())
  it('rejects an unknown discount', () =>
    expect(eligibleDiscount(null, now, false)).toBeNull())
  it('rejects an expired discount at its expiry instant', () =>
    expect(
      eligibleDiscount({ ...discount, expiresAt: now }, now, false),
    ).toBeNull())
  it('rejects inactive and invalid discounts', () => {
    expect(
      eligibleDiscount({ ...discount, active: false }, now, false),
    ).toBeNull()
    expect(
      eligibleDiscount({ ...discount, percent: 101 }, now, false),
    ).toBeNull()
  })
})

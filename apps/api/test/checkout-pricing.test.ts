import { describe, expect, it } from 'vitest'
import { calculateTotals } from '../src/checkout/pricing.js'

describe('checkout pricing in centavos', () => {
  it.each([
    [199_999, 12_000],
    [200_000, 0],
    [200_001, 0],
  ])('calculates shipping at %i', (subtotal, shipping) => {
    expect(calculateTotals(subtotal).shipping).toBe(shipping)
  })
  it('rounds merchandise discounts to the nearest centavo and excludes shipping', () => {
    expect(calculateTotals(10_005, 10)).toEqual({
      subtotal: 10_005,
      discountAmount: 1001,
      shipping: 12_000,
      total: 21_004,
    })
  })
  it('uses the subtotal before discount for free shipping', () => {
    expect(calculateTotals(200_000, 10)).toEqual({
      subtotal: 200_000,
      discountAmount: 20_000,
      shipping: 0,
      total: 180_000,
    })
  })
  it.each([
    [-1, 0],
    [1.5, 0],
    [100, -1],
    [100, 101],
  ])('rejects invalid pricing input', (subtotal, percent) => {
    expect(() => calculateTotals(subtotal, percent)).toThrow()
  })
})

import { expect, it } from 'vitest'
import { overlapKeys, resolveImport } from './resolveImport'
it('requires a decision for each overlapping item and preserves unrelated edits', () => {
  const imported = {
    wishlist: ['shirt'],
    cart: [{ variantId: 'one', quantity: 2 }],
  }
  const current = {
    wishlist: ['shirt', 'bag'],
    cart: [
      { variantId: 'one', quantity: 3 },
      { variantId: 'two', quantity: 1 },
    ],
  }
  expect(overlapKeys(imported, current)).toEqual(['wishlist:shirt', 'cart:one'])
  expect(() => resolveImport(imported, current, {})).toThrow('Choose how')
  expect(
    resolveImport(imported, current, {
      'wishlist:shirt': 'subtract',
      'cart:one': 'subtract',
    }),
  ).toEqual({
    wishlist: ['bag'],
    cart: [
      { variantId: 'one', quantity: 1 },
      { variantId: 'two', quantity: 1 },
    ],
  })
  expect(
    resolveImport(imported, current, {
      'wishlist:shirt': 'keep',
      'cart:one': 'keep',
    }),
  ).toEqual(current)
})

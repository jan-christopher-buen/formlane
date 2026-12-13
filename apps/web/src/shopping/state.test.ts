import { describe, expect, it } from 'vitest'
import {
  cartReducer,
  wishlistReducer,
  readStored,
  cartSchema,
  wishlistSchema,
} from './state'
describe('guest shopping state', () => {
  it('toggles wishlist immutably without duplicates', () => {
    const original = ['shirt']
    expect(
      wishlistReducer(original, { type: 'toggle', slug: 'shirt' }),
    ).toEqual([])
    expect(wishlistReducer(original, { type: 'toggle', slug: 'belt' })).toEqual(
      ['shirt', 'belt'],
    )
    expect(original).toEqual(['shirt'])
  })
  it('merges variants, keeps distinct variants, and enforces quantity boundaries', () => {
    const first = cartReducer([], { type: 'add', id: 'one' })
    const next = cartReducer(first, { type: 'add', id: 'one' })
    expect(first[0]?.quantity).toBe(1)
    expect(next[0]?.quantity).toBe(2)
    const two = cartReducer(next, { type: 'add', id: 'two' })
    expect(two).toHaveLength(2)
    expect(cartReducer(two, { type: 'quantity', id: 'one', quantity: 0 })).toBe(
      two,
    )
    expect(
      cartReducer(two, { type: 'quantity', id: 'one', quantity: 21 }),
    ).toBe(two)
    expect(cartReducer(two, { type: 'remove', id: 'one' })).toEqual([
      { variantId: 'two', quantity: 1 },
    ])
  })
  it('rejects corrupt, unsupported and invalid persisted values', () => {
    expect(readStored('{', cartSchema, [])).toEqual([])
    expect(
      readStored('{"version":2,"data":["shirt"]}', wishlistSchema, []),
    ).toEqual([])
    expect(
      readStored(
        '{"version":1,"data":[{"variantId":"a","quantity":0}]}',
        cartSchema,
        [],
      ),
    ).toEqual([])
    expect(
      readStored('{"version":1,"data":["shirt"]}', wishlistSchema, []),
    ).toEqual(['shirt'])
  })
})

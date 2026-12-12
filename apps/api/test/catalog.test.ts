import { describe, expect, it } from 'vitest'
import { listingQuery, productSlug } from '../src/catalog/validation.js'

describe('catalog validation', () => {
  it('supplies pagination and sort defaults', () => {
    expect(listingQuery.parse({})).toMatchObject({
      page: 1,
      limit: 12,
      sort: 'newest',
    })
  })
  it.each([
    { page: '0' },
    { limit: '49' },
    { page: '1.5' },
    { page: ['1', '2'] },
    { minPrice: '-1' },
    { minPrice: '50', maxPrice: '49' },
    { sort: 'unknown' },
    { inStock: 'yes' },
    { extra: 'x' },
    { q: '' },
  ])('rejects invalid queries', (q) => {
    expect(listingQuery.safeParse(q).success).toBe(false)
  })
  it.each(['UPPER', 'bad slug', '../x', ''])(
    'rejects invalid product slugs',
    (slug) => {
      expect(productSlug.safeParse(slug).success).toBe(false)
    },
  )
})

import { mapDetail } from '../src/catalog/catalog.js'

describe('catalog response mapping', () => {
  it('maps missing stock and excludes private inventory values', () => {
    const product = {
      name: 'Sample',
      slug: 'sample',
      description: 'Description',
      materials: 'Cotton',
      careInstructions: 'Wash',
      price: 100,
      category: { name: 'Category', slug: 'category' },
      productType: { name: 'Type', slug: 'type' },
      images: [],
      variants: [
        {
          id: 'one',
          color: { name: 'Blue', slug: 'blue', hex: '#0000FF' },
          size: { name: 'Small', code: 'S', displayOrder: 1 },
          inventory: null,
        },
        {
          id: 'two',
          color: { name: 'Blue', slug: 'blue', hex: '#0000FF' },
          size: { name: 'Medium', code: 'M', displayOrder: 2 },
          inventory: { quantity: 2 },
        },
      ],
    }
    const result = mapDetail(product)
    expect(result.available).toBe(true)
    expect(result.variants.map((v) => v.available)).toEqual([false, true])
    expect(result.colors).toHaveLength(1)
    expect(result.sizes.map((s) => s.code)).toEqual(['S', 'M'])
    expect(JSON.stringify(result)).not.toContain('quantity')
  })
})

describe('price filter bounds', () => {
  it.each(['0', '2147483647'])('accepts %s centavos', (price) => {
    expect(
      listingQuery.safeParse({ minPrice: price, maxPrice: price }).success,
    ).toBe(true)
  })
  it.each(['2147483648', '99999999999999999999999999999', '-1', '1.2'])(
    'rejects %s centavos',
    (price) => {
      expect(listingQuery.safeParse({ minPrice: price }).success).toBe(false)
      expect(listingQuery.safeParse({ maxPrice: price }).success).toBe(false)
    },
  )
})

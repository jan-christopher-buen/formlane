import { describe, expect, it, vi } from 'vitest'
import type { Prisma } from '@prisma/client'
import {
  categoryId,
  colorId,
  productId,
  productTypeId,
  sizeId,
  variantId,
} from '../src/admin/products/ids.js'
import { recordProductActivity } from '../src/admin/products/activity.js'

describe('catalog identifiers', () => {
  it('accepts generated and entity-specific seed identifiers while rejecting malformed IDs', () => {
    const generated = 'cm12345678901234567890123'
    for (const [schema, seed] of [
      [productId, 'seed-product-cotton-shirt'],
      [variantId, 'seed-variant-cotton-shirt-ink'],
      [categoryId, 'seed-category-women'],
      [productTypeId, 'seed-type-shirts'],
      [colorId, 'seed-color-ink'],
      [sizeId, 'seed-size-ONE'],
    ] as const) {
      expect(schema.safeParse(generated).success).toBe(true)
      expect(schema.safeParse(seed).success).toBe(true)
      expect(schema.safeParse('seed-other-value').success).toBe(false)
      expect(schema.safeParse('seed-product-' + 'x'.repeat(121)).success).toBe(
        false,
      )
      expect(schema.safeParse('../bad').success).toBe(false)
    }
    expect(productId.safeParse('seed-variant-cotton-shirt-ink').success).toBe(
      false,
    )
    expect(sizeId.safeParse('seed-size-XL').success).toBe(false)
  })
  it('keeps actor IDs strict and matches the resource ID to its type', async () => {
    const create = vi.fn()
    const tx = {
      adminActivity: { create },
    } as unknown as Prisma.TransactionClient
    await expect(
      recordProductActivity(tx, {
        actorId: 'seed-product-shirt',
        action: 'PRODUCT_UPDATED',
        resourceType: 'PRODUCT',
        resourceId: 'seed-product-shirt',
      }),
    ).rejects.toThrow()
    await expect(
      recordProductActivity(tx, {
        actorId: 'cm12345678901234567890123',
        action: 'VARIANT_UPDATED',
        resourceType: 'VARIANT',
        resourceId: 'seed-product-shirt',
      }),
    ).rejects.toThrow()
    expect(create).not.toHaveBeenCalled()
  })
})

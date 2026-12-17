import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { ProductGrid } from './ProductGrid'
vi.mock('../shopping/WishlistButton', () => ({ WishlistButton: () => null }))
it('recovers a product card after its image changes', () => {
  vi.spyOn(HTMLImageElement.prototype, 'getBoundingClientRect').mockReturnValue(
    { width: 200, height: 200 } as DOMRect,
  )
  const make = (key: string) => ({
    name: 'Test',
    slug: 'test',
    price: 100,
    currency: 'PHP',
    image: {
      path: `/api/product-images/${key.repeat(48)}/1600.webp`,
      alt: 'Test',
    },
    available: true,
    category: { name: 'Test', slug: 'test' },
    productType: { name: 'Test', slug: 'test' },
  })
  const view = render(<ProductGrid products={[make('a')]} />)
  fireEvent.error(view.container.querySelector('img')!)
  expect(screen.getByText('Image coming soon')).toBeInTheDocument()
  view.rerender(<ProductGrid products={[make('b')]} />)
  expect(view.container.querySelector('img')).toHaveAttribute(
    'src',
    `/api/product-images/${'b'.repeat(48)}/400.webp`,
  )
  view.rerender(<ProductGrid products={[make('a')]} />)
  expect(view.container.querySelector('img')).toHaveAttribute(
    'src',
    `/api/product-images/${'a'.repeat(48)}/400.webp`,
  )
})

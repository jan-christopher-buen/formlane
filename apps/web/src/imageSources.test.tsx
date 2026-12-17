import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { imageDerivative } from './imageSources'
import { ResponsiveImage } from './components/ResponsiveImage'
import { ShoppingImage } from './shopping/ShoppingImage'
import { CheckoutImage } from './checkout/CheckoutImage'

const a = `/api/product-images/${'a'.repeat(48)}/1600.webp`
const b = `/api/product-images/${'b'.repeat(48)}/1600.webp`

describe('uploaded derivatives', () => {
  it('uses the longest rendered dimension and pixel density without asserting intrinsic widths', () => {
    expect(imageDerivative(a, 90, 200, 2)).toMatch(/400\.webp$/)
    expect(imageDerivative(a, 150, 300, 2)).toMatch(/800\.webp$/)
    expect(imageDerivative(a, 700, 400, 2)).toMatch(/1600\.webp$/)
    expect(imageDerivative(a, 0, 0, 2)).toBeUndefined()
    expect(imageDerivative('/images/products/a.webp', 0, 0, 1)).toBe(
      '/images/products/a.webp',
    )
  })
  it('selects by measured size and retries when the source changes', () => {
    vi.spyOn(
      HTMLImageElement.prototype,
      'getBoundingClientRect',
    ).mockReturnValue({ width: 120, height: 120 } as DOMRect)
    vi.stubGlobal('devicePixelRatio', 2)
    const view = render(
      <ResponsiveImage path={a} alt="Product" fallback={<p>Unavailable</p>} />,
    )
    const img = screen.getByAltText('Product')
    expect(img).toHaveAttribute('src', a.replace('1600.webp', '400.webp'))
    expect(img).not.toHaveAttribute('srcset')
    expect(img).not.toHaveAttribute('width')
    fireEvent.error(img)
    expect(screen.getByText('Unavailable')).toBeInTheDocument()
    view.rerender(
      <ResponsiveImage path={b} alt="Product" fallback={<p>Unavailable</p>} />,
    )
    expect(screen.getByAltText('Product')).toHaveAttribute(
      'src',
      b.replace('1600.webp', '400.webp'),
    )
  })
  it.each(['shopping', 'checkout'])(
    'recovers from a failed %s image when its path changes',
    (kind) => {
      vi.spyOn(
        HTMLImageElement.prototype,
        'getBoundingClientRect',
      ).mockReturnValue({ width: 100, height: 100 } as DOMRect)
      const component = (path: string) =>
        kind === 'shopping' ? (
          <ShoppingImage
            slug="test"
            image={{ path, alt: 'Product' }}
            sizes="100px"
          />
        ) : (
          <CheckoutImage path={path} alt="Product" size={100} />
        )
      const view = render(component(a))
      fireEvent.error(screen.getByAltText('Product'))
      expect(
        kind === 'shopping'
          ? screen.getByText('Image unavailable')
          : screen.getByRole('img', { name: 'Image unavailable' }),
      ).toBeInTheDocument()
      view.rerender(component(b))
      expect(screen.getByAltText('Product')).toHaveAttribute(
        'src',
        b.replace('1600.webp', '400.webp'),
      )
      view.rerender(component(a))
      expect(screen.getByAltText('Product')).toHaveAttribute(
        'src',
        a.replace('1600.webp', '400.webp'),
      )
    },
  )
})

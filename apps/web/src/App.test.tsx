import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from './App'
import { filterQuery, price } from './api'

const product = {
  name: 'Cotton Shirt',
  slug: 'cotton-shirt',
  price: 149000,
  currency: 'PHP',
  image: {
    path: '/images/products/cotton-shirt/main.webp',
    alt: 'Cotton shirt',
  },
  available: true,
  category: { name: 'Women', slug: 'women' },
  productType: { name: 'Shirts', slug: 'shirts' },
}
const listing = {
  data: [product],
  pagination: { page: 1, limit: 12, total: 1, totalPages: 1 },
}
const color = { name: 'Ink', slug: 'ink', hex: '#111111' }
const detail = {
  ...product,
  description: 'A cotton shirt',
  materials: 'Cotton',
  careInstructions: 'Wash cold',
  images: [{ path: product.image.path, alt: 'Cotton shirt', color: null }],
  colors: [color],
  sizes: [
    { name: 'Small', code: 'S' },
    { name: 'Medium', code: 'M' },
  ],
  variants: [
    { id: 'a', color, size: { name: 'Small', code: 'S' }, available: true },
    { id: 'b', color, size: { name: 'Medium', code: 'M' }, available: false },
  ],
}
const filters = {
  categories: [product.category],
  types: [product.productType],
  colors: [color],
  sizes: detail.sizes,
}
function mockApi() {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) =>
      Promise.resolve({
        ok: true,
        json: async () =>
          url.includes('/filters')
            ? filters
            : url.includes('/products/cotton-shirt')
              ? { data: detail }
              : listing,
      }),
    ),
  )
}
async function renderGuest() {
  const catalogFetch = vi.mocked(fetch)
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, options?: RequestInit) => {
      if (url === '/api/auth/session')
        return Promise.resolve({
          ok: true,
          json: async () => ({ customer: null }),
        })
      return catalogFetch(url, options)
    }),
  )
  const view = render(<App />)
  await screen.findByRole('link', { name: 'Sign in' })
  return view
}
afterEach(() => {
  window.history.replaceState({}, '', '/')
})
describe('storefront', () => {
  it('renders the homepage and API-driven product cards', async () => {
    mockApi()
    await renderGuest()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Everyday Forms',
    )
    expect(await screen.findByText('Cotton Shirt')).toBeInTheDocument()
    expect(screen.getByText(price(149000))).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: /shop collection/i }),
    ).toHaveAttribute('href', '/shop')
    expect(screen.getAllByRole('link', { name: 'Women' })[0]).toHaveAttribute(
      'href',
      '/collections/women',
    )
  })
  it('formats peso prices including centavos', () => {
    expect(price(149000)).toContain('1,490')
    expect(price(7950)).toContain('79.50')
  })
  it('opens search and mobile navigation with keyboard controls', async () => {
    mockApi()
    await renderGuest()
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }))
    expect(screen.getByRole('button', { name: 'Close menu' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.getByRole('button', { name: 'Open menu' })).toHaveAttribute(
      'aria-expanded',
      'false',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    expect(
      screen.getByRole('searchbox', { name: 'Search the collection' }),
    ).toHaveFocus()
  })
  it('uses collection URL state for API filtering, sorting and pagination', async () => {
    window.history.pushState(
      {},
      '',
      '/collections/women?color=ink&sort=price_asc&page=2',
    )
    mockApi()
    await renderGuest()
    await screen.findByText('Cotton Shirt')
    expect(
      vi
        .mocked(fetch)
        .mock.calls.some(
          ([url]) =>
            String(url).includes('color=ink') &&
            String(url).includes('category=women') &&
            String(url).includes('page=2'),
        ),
    ).toBe(true)
    expect(screen.getByLabelText('Sort by')).toHaveValue('price_asc')
    expect(screen.getByRole('link', { name: /previous/i })).toHaveAttribute(
      'href',
      expect.stringContaining('page=1'),
    )
  })
  it('shows search empty and loading states', async () => {
    window.history.pushState({}, '', '/search?q=unknown')
    let release!: () => void
    const waitForSearch = new Promise<void>((resolve) => {
      release = resolve
    })
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string) =>
        Promise.resolve({
          ok: true,
          json: async () =>
            url.includes('/filters')
              ? filters
              : (await waitForSearch,
                {
                  ...listing,
                  data: [],
                  pagination: {
                    ...listing.pagination,
                    total: 0,
                    totalPages: 0,
                  },
                }),
        }),
      ),
    )
    await renderGuest()
    expect(screen.getAllByRole('status').length).toBeGreaterThan(0)
    release()
    expect(await screen.findByText(/No pieces found/)).toBeInTheDocument()
    expect(screen.getByLabelText('Search products')).toHaveValue('unknown')
  })
  it('shows an error when the API is unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    await renderGuest()
    expect(await screen.findByRole('alert')).toHaveTextContent('couldn’t load')
  })
  it('renders product details and correct variant availability', async () => {
    window.history.pushState({}, '', '/products/cotton-shirt')
    mockApi()
    await renderGuest()
    expect(
      await screen.findByRole('heading', { name: 'Cotton Shirt' }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Medium/ })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'Small' }))
    expect(screen.getByRole('status')).toHaveTextContent('Available')
    fireEvent.click(screen.getByRole('button', { name: 'Model view' }))
    expect(
      screen.getByAltText('Cotton Shirt styled on a model'),
    ).toBeInTheDocument()
  })
  it('shows not found for a missing product', async () => {
    window.history.pushState({}, '', '/products/missing')
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 404 }),
    )
    await renderGuest()
    expect(
      await screen.findByRole('heading', { name: 'Page not found.' }),
    ).toBeInTheDocument()
  })
  it('aborts a pending request on unmount', async () => {
    let signal: AbortSignal | undefined
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, options: { signal: AbortSignal }) => {
        signal = options.signal
        return new Promise(() => {})
      }),
    )
    const { unmount } = await renderGuest()
    await waitFor(() => expect(signal).toBeDefined())
    unmount()
    expect(signal?.aborted).toBe(true)
  })
})

it('builds clean filter URLs with peso amounts converted to centavos', () => {
  const form = new FormData()
  form.set('sort', 'price_asc')
  form.set('color', '')
  form.set('minPrice', '1490.25')
  expect(filterQuery(form).toString()).toBe('sort=price_asc&minPrice=149025')
})

it('keeps header panels exclusive and restores focus on Escape', async () => {
  mockApi()
  await renderGuest()
  fireEvent.click(screen.getByRole('button', { name: 'Open menu' }))
  fireEvent.click(screen.getByRole('button', { name: 'Search' }))
  expect(screen.getByRole('button', { name: 'Open menu' })).toHaveAttribute(
    'aria-expanded',
    'false',
  )
  expect(
    screen.getByRole('searchbox', { name: 'Search the collection' }),
  ).toHaveFocus()
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(screen.getByRole('button', { name: 'Search' })).toHaveFocus()
  expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
})

it('synchronizes restored controls with the URL on history navigation', async () => {
  window.history.replaceState({}, '', '/shop?type=shirts')
  mockApi()
  await renderGuest()
  await screen.findByText('Cotton Shirt')
  expect(screen.getByLabelText('Type')).toHaveValue('shirts')
  window.history.pushState({}, '', '/shop')
  fireEvent.popState(window)
  await waitFor(() => expect(screen.getByLabelText('Type')).toHaveValue(''))
})

it('rejects reversed prices with an actionable message', async () => {
  window.history.replaceState({}, '', '/shop')
  mockApi()
  await renderGuest()
  await screen.findByText('Cotton Shirt')
  fireEvent.change(screen.getByLabelText('Min price (₱)'), {
    target: { value: '100' },
  })
  fireEvent.change(screen.getByLabelText('Max price (₱)'), {
    target: { value: '10' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Minimum price')
})

it('rejects malformed responses and allows retry', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ data: [{}] }) })
      .mockResolvedValue({ ok: true, json: async () => listing }),
  )
  await renderGuest()
  expect(await screen.findByRole('alert')).toHaveTextContent('couldn’t load')
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('Cotton Shirt')).toBeInTheDocument()
})

it('ignores tracking parameters and invalid or ambiguous catalog inputs', async () => {
  window.history.replaceState(
    {},
    '',
    '/shop?utm_source=ad&type=shirts&type=belts&color=ink&page=-1',
  )
  mockApi()
  await renderGuest()
  await screen.findByText('Cotton Shirt')
  const urls = vi.mocked(fetch).mock.calls.map(([url]) => String(url))
  const query = urls.find((url) => url.startsWith('/api/products?'))!
  expect(query).toContain('color=ink')
  expect(query).not.toMatch(/utm_source|type=|page=/)
})

it('shows a fallback when a product image fails and can switch gallery views', async () => {
  window.history.replaceState({}, '', '/products/cotton-shirt')
  mockApi()
  await renderGuest()
  const image = await screen.findByAltText('Cotton Shirt')
  fireEvent.error(image)
  expect(screen.getByText('Image coming soon')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Model view' }))
  expect(
    screen.getByAltText('Cotton Shirt styled on a model'),
  ).toBeInTheDocument()
})

it('warns on whitespace-only search URLs', async () => {
  window.history.replaceState({}, '', '/search?q=%20%20')
  mockApi()
  await renderGuest()
  expect(screen.getByRole('alert')).toHaveTextContent('Enter a search term')
})

it('requires a valid selected variant before adding to the bag', async () => {
  window.history.pushState({}, '', '/products/cotton-shirt')
  mockApi()
  await renderGuest()
  await screen.findByRole('heading', { name: 'Cotton Shirt' })
  fireEvent.click(screen.getByRole('button', { name: 'Add to bag' }))
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Choose an available size',
  )
  expect(
    vi
      .mocked(fetch)
      .mock.calls.some(([url]) => String(url).includes('/api/cart/validate')),
  ).toBe(false)
})

it('shows uploaded gallery photos and their descriptive alt text', async () => {
  window.history.replaceState({}, '', '/products/cotton-shirt')
  const key1 = 'a'.repeat(48),
    key2 = 'b'.repeat(48)
  const uploaded = {
    ...detail,
    images: [
      {
        path: `/api/product-images/${key1}/1600.webp`,
        alt: 'Front view',
        color: null,
      },
      {
        path: `/api/product-images/${key2}/1600.webp`,
        alt: 'Detail view',
        color: 'ink',
      },
    ],
  }
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) =>
      Promise.resolve({
        ok: true,
        json: async () =>
          url.includes('/products/cotton-shirt') ? { data: uploaded } : listing,
      }),
    ),
  )
  await renderGuest()
  const detailImage = await screen.findByAltText('Detail view')
  expect(detailImage).not.toHaveAttribute('srcset')
  fireEvent.error(detailImage)
  expect(screen.getByText('Image coming soon')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'View 2' }))
  expect(screen.getByAltText('Front view')).toBeInTheDocument()
})

it('prefers matching color photos and never substitutes another color when none match', async () => {
  window.history.replaceState({}, '', '/products/cotton-shirt')
  const sand = { name: 'Sand', slug: 'sand', hex: '#cccccc' }
  const uploaded = {
    ...detail,
    colors: [color, sand],
    images: [
      {
        path: `/api/product-images/${'a'.repeat(48)}/1600.webp`,
        alt: 'Generic photo',
        color: null,
      },
      {
        path: `/api/product-images/${'b'.repeat(48)}/1600.webp`,
        alt: 'Ink photo',
        color: 'ink',
      },
    ],
  }
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) =>
      Promise.resolve({
        ok: true,
        json: async () =>
          url.includes('/products/cotton-shirt') ? { data: uploaded } : listing,
      }),
    ),
  )
  await renderGuest()
  expect(await screen.findByAltText('Ink photo')).toBeInTheDocument()
  expect(
    screen.queryByText('Photography may show a different color.'),
  ).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Sand' }))
  expect(screen.getByAltText('Generic photo')).toBeInTheDocument()
  expect(
    screen.getByText('Photography may show a different color.'),
  ).toBeInTheDocument()
})

it('shows an empty state when only a different color has photography', async () => {
  window.history.replaceState({}, '', '/products/cotton-shirt')
  const sand = { name: 'Sand', slug: 'sand', hex: '#cccccc' }
  const uploaded = {
    ...detail,
    colors: [color, sand],
    images: [
      {
        path: `/api/product-images/${'a'.repeat(48)}/1600.webp`,
        alt: 'Ink photo',
        color: 'ink',
      },
    ],
  }
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) =>
      Promise.resolve({
        ok: true,
        json: async () =>
          url.includes('/products/cotton-shirt') ? { data: uploaded } : listing,
      }),
    ),
  )
  await renderGuest()
  expect(await screen.findByAltText('Ink photo')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Sand' }))
  expect(screen.queryByAltText('Ink photo')).not.toBeInTheDocument()
  expect(
    screen.getByText('No photography is available for this color.'),
  ).toBeInTheDocument()
})

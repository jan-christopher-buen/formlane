import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Products } from './Products'
import { RequestError } from '../auth/AuthProvider'
import { StrictMode } from 'react'
const api = vi.fn(),
  request = vi.fn()
vi.mock('../auth/AuthProvider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../auth/AuthProvider')>()),
  useAuth: () => ({
    customer: { id: 'admin' },
    authenticatedFetch: api,
    request,
  }),
}))
const metadata = {
  data: {
    categories: [{ id: 'seed-category-women', name: 'Women' }],
    productTypes: [{ id: 'seed-type-shirt', name: 'Shirt' }],
  },
}
const product = {
  id: 'seed-product-shirt',
  name: 'Shirt',
  slug: 'shirt',
  description: 'Description',
  materials: 'Cotton',
  careInstructions: 'Wash',
  price: 149050,
  version: 1,
  status: 'DRAFT',
  category: { id: 'seed-category-women', name: 'Women', active: true },
  productType: { id: 'seed-type-shirt', name: 'Shirt' },
  images: [],
  variants: [],
}
const listing = {
  data: [{ ...product, _count: { variants: 0 } }],
  pagination: { page: 1, totalPages: 1, total: 1 },
}
function response(body: unknown, status = 200) {
  return Promise.resolve({ ok: status === 200, status, json: async () => body })
}
afterEach(() => {
  vi.clearAllMocks()
  history.replaceState({}, '', '/')
  vi.restoreAllMocks()
})
it('browses seeded products and persists status filters', async () => {
  history.replaceState({}, '', '/admin/products')
  api.mockImplementation((url: string) =>
    response(url.includes('metadata') ? metadata : listing),
  )
  render(
    <StrictMode>
      <Products />
    </StrictMode>,
  )
  expect(await screen.findByText('Shirt')).toBeInTheDocument()
  expect(screen.getByText('₱1,490.50')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Draft' }))
  expect(location.search).toBe('?status=DRAFT')
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      expect.stringContaining('status=DRAFT'),
      expect.anything(),
      'admin',
    ),
  )
})
it('validates fields and creates a draft with exact centavos', async () => {
  history.replaceState({}, '', '/admin/products/new')
  api.mockImplementation(() => response(metadata))
  request.mockResolvedValue({ data: product })
  render(<Products />)
  fireEvent.click(await screen.findByRole('button', { name: 'Create draft' }))
  expect(screen.getByText('Enter a product name.')).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Product name'), {
    target: { value: 'Shirt' },
  })
  fireEvent.change(screen.getByLabelText('Price (PHP)'), {
    target: { value: '1490.50' },
  })
  fireEvent.change(screen.getByLabelText('Category'), {
    target: { value: 'seed-category-women' },
  })
  fireEvent.change(screen.getByLabelText('Product type'), {
    target: { value: 'seed-type-shirt' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Create draft' }))
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith(
      '/admin/products',
      expect.objectContaining({ price: 149050 }),
      'POST',
      'admin',
    ),
  )
  expect(await screen.findByText(/Before publishing/)).toHaveTextContent(
    'primary image',
  )
  expect(location.pathname).toBe('/admin/products/seed-product-shirt/edit')
})
it('preserves unsaved input on a stale version conflict', async () => {
  history.replaceState({}, '', '/admin/products/seed-product-shirt/edit')
  api.mockImplementation((url: string) =>
    response(url.includes('metadata') ? metadata : { data: product }),
  )
  request.mockRejectedValue(new RequestError('conflict', 409))
  render(<Products />)
  const name = await screen.findByLabelText('Product name')
  fireEvent.change(name, { target: { value: 'Edited shirt' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Your edits are preserved',
  )
  expect(name).toHaveValue('Edited shirt')
  const event = new Event('beforeunload', { cancelable: true })
  expect(window.dispatchEvent(event)).toBe(false)
  expect(name).toHaveValue('Edited shirt')
})
it('shows an error with retry for malformed responses', async () => {
  history.replaceState({}, '', '/admin/products')
  api.mockImplementation((url: string) =>
    response(url.includes('metadata') ? metadata : {}),
  )
  render(<Products />)
  expect(
    await screen.findByRole('heading', { name: 'Unable to load products' }),
  ).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
})
it('publishes an eligible draft and archives and restores it', async () => {
  history.replaceState({}, '', '/admin/products/seed-product-shirt/edit')
  const eligible = {
    ...product,
    images: [{ id: 'seed-image-shirt', path: '/image.webp', alt: 'Shirt' }],
    variants: [
      {
        id: 'seed-variant-shirt',
        active: true,
        sku: 'SHIRT-M',
        color: { id: 'seed-color-ink', name: 'Ink' },
        size: { name: 'M' },
      },
    ],
  }
  api.mockImplementation((url: string) =>
    response(url.includes('metadata') ? metadata : { data: eligible }),
  )
  request
    .mockResolvedValueOnce({
      data: { ...eligible, status: 'ACTIVE', version: 2 },
    })
    .mockResolvedValueOnce({
      data: { ...eligible, status: 'ARCHIVED', version: 3 },
    })
    .mockResolvedValueOnce({
      data: { ...eligible, status: 'DRAFT', version: 4 },
    })
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  render(<Products />)
  fireEvent.click(await screen.findByRole('button', { name: 'Publish' }))
  expect(
    await screen.findByRole('link', { name: /View product/ }),
  ).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Archive product' }))
  fireEvent.click(
    await screen.findByRole('button', { name: 'Restore to draft' }),
  )
  expect(await screen.findByRole('button', { name: 'Publish' })).toBeEnabled()
  expect(request).toHaveBeenLastCalledWith(
    '/admin/products/seed-product-shirt/restore',
    { version: 3 },
    'POST',
    'admin',
  )
})

it('requests metadata once on a new product', async () => {
  history.replaceState({}, '', '/admin/products/new')
  api.mockImplementation(() => response(metadata))
  render(
    <StrictMode>
      <Products />
    </StrictMode>,
  )
  await screen.findByLabelText('Product name')
  expect(api).toHaveBeenCalledTimes(1)
})
it('keeps search focus and ignores stale responses during repeated searches', async () => {
  history.replaceState({}, '', '/admin/products')
  let resolveOld!: (value: unknown) => void
  api.mockImplementation((url: string) => {
    if (url.includes('metadata')) return response(metadata)
    if (url.includes('q=old'))
      return new Promise((resolve) => {
        resolveOld = resolve
      })
    return response(listing)
  })
  render(<Products />)
  const input = (await screen.findByLabelText(
    'Search products',
  )) as HTMLInputElement
  input.focus()
  fireEvent.change(input, { target: { value: 'old' } })
  input.setSelectionRange(2, 2)
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      expect.stringContaining('q=old'),
      expect.anything(),
      'admin',
    ),
  )
  expect(input).toHaveFocus()
  expect(input.selectionStart).toBe(2)
  fireEvent.change(input, { target: { value: 'new' } })
  await waitFor(() =>
    expect(api).toHaveBeenCalledWith(
      expect.stringContaining('q=new'),
      expect.anything(),
      'admin',
    ),
  )
  expect(input).toHaveFocus()
  resolveOld(
    await response({
      ...listing,
      data: [{ ...listing.data[0], name: 'Stale product' }],
    }),
  )
  await screen.findByText('Shirt')
  expect(screen.queryByText('Stale product')).not.toBeInTheDocument()
})
it('retains list filters in editor links and corrects out-of-range pages', async () => {
  history.replaceState({}, '', '/admin/products?status=DRAFT&page=3')
  api.mockImplementation((url: string) =>
    response(
      url.includes('metadata')
        ? metadata
        : {
            ...listing,
            pagination: {
              page: url.includes('page=3') ? 3 : 1,
              totalPages: 1,
              total: 1,
            },
          },
    ),
  )
  render(<Products />)
  await waitFor(() => expect(location.search).toBe('?status=DRAFT'))
  const link = await screen.findByRole('link', { name: 'Shirt' })
  expect(link.getAttribute('href')).toContain(
    encodeURIComponent('/admin/products?status=DRAFT'),
  )
  expect(screen.getByText('variants').parentElement).toHaveTextContent(
    '0 variants',
  )
})
it('does not prompt for a new-tab product view while dirty', async () => {
  history.replaceState(
    {},
    '',
    '/admin/products/seed-product-shirt/edit?returnTo=%2Fadmin%2Fproducts%3Fpage%3D2',
  )
  api.mockImplementation((url: string) =>
    response(
      url.includes('metadata')
        ? metadata
        : { data: { ...product, status: 'ACTIVE' } },
    ),
  )
  const confirmation = vi.spyOn(window, 'confirm').mockReturnValue(false)
  render(<Products />)
  fireEvent.change(await screen.findByLabelText('Product name'), {
    target: { value: 'Changed' },
  })
  const view = screen.getByRole('link', { name: /View product/ })
  expect(view).toHaveAttribute('target', '_blank')
  fireEvent.click(view)
  expect(confirmation).not.toHaveBeenCalled()
  expect(screen.getByRole('link', { name: '← Products' })).toHaveAttribute(
    'href',
    '/admin/products?page=2',
  )
})
it('shows an accessible fallback when a product thumbnail fails', async () => {
  history.replaceState({}, '', '/admin/products')
  api.mockImplementation((url: string) =>
    response(
      url.includes('metadata')
        ? metadata
        : {
            ...listing,
            data: [
              {
                ...listing.data[0],
                images: [{ path: '/images/missing.webp', alt: 'Shirt photo' }],
              },
            ],
          },
    ),
  )
  render(<Products />)
  fireEvent.error(await screen.findByAltText('Shirt photo'))
  expect(screen.getByText('Image unavailable')).toBeInTheDocument()
})
it('uploads an image without discarding unsaved product fields', async () => {
  history.replaceState({}, '', '/admin/products/seed-product-shirt/edit')
  const img = {
    id: 'seed-image-shirt',
    path: '/images/shirt.webp',
    alt: 'Shirt',
    colorId: null,
  }
  api.mockImplementation((url: string, init?: RequestInit) => {
    if (url.includes('/csrf')) return response({ csrfToken: 'test' })
    if (url.endsWith('/images') && init?.method === 'POST')
      return response({ data: { ...product, version: 2, images: [img] } })
    return response(url.includes('metadata') ? metadata : { data: product })
  })
  render(<Products />)
  fireEvent.change(await screen.findByLabelText('Product name'), {
    target: { value: 'Unsaved name' },
  })
  const file = new File(['image'], 'photo.png', { type: 'image/png' })
  fireEvent.change(screen.getByLabelText('Image file'), {
    target: { files: [file] },
  })
  fireEvent.change(screen.getByLabelText('New image alt text'), {
    target: { value: 'Shirt' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Upload image' }))
  expect(await screen.findByText('Images updated.')).toBeInTheDocument()
  expect(screen.getByLabelText('Product name')).toHaveValue('Unsaved name')
  expect(screen.getByAltText('Shirt')).toBeInTheDocument()
})

import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Products } from './Products'
import { RequestError } from '../auth/AuthProvider'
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
  render(<Products />)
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
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  fireEvent.click(screen.getByRole('link', { name: '← Products' }))
  expect(confirm).toHaveBeenCalled()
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

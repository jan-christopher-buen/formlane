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
      true,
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
    true,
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
it('adds a variant and refreshes the product version without losing form edits', async () => {
  history.replaceState({}, '', '/admin/products/seed-product-shirt/edit')
  const options = {
    data: {
      ...metadata.data,
      colors: [{ id: 'seed-color-ink', name: 'Ink' }],
      sizes: [{ id: 'seed-size-M', name: 'Medium' }],
    },
  }
  let reads = 0
  api.mockImplementation((url: string) => {
    if (url.includes('metadata')) return response(options)
    reads++
    return response({
      data:
        reads > 1
          ? {
              ...product,
              version: 2,
              variants: [
                {
                  id: 'seed-variant-shirt',
                  version: 1,
                  sku: 'SKU-M',
                  colorId: 'seed-color-ink',
                  sizeId: 'seed-size-M',
                  active: true,
                  color: { id: 'seed-color-ink', name: 'Ink' },
                  size: { name: 'Medium' },
                  inventory: { quantity: 0 },
                },
              ],
            }
          : product,
    })
  })
  request.mockResolvedValue({ data: {} })
  render(<Products />)
  fireEvent.change(await screen.findByLabelText('Product name'), {
    target: { value: 'Unsaved name' },
  })
  fireEvent.change(screen.getByLabelText('SKU'), { target: { value: 'sku-m' } })
  fireEvent.change(screen.getByLabelText('Color'), {
    target: { value: 'seed-color-ink' },
  })
  fireEvent.change(screen.getByLabelText('Size'), {
    target: { value: 'seed-size-M' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Add variant' }))
  expect(await screen.findByText('Variant updated.')).toBeInTheDocument()
  expect(screen.getByLabelText('Product name')).toHaveValue('Unsaved name')
  expect(request).toHaveBeenCalledWith(
    '/admin/products/seed-product-shirt/variants',
    expect.objectContaining({ productVersion: 1, sku: 'SKU-M' }),
    'POST',
    'admin',
    true,
  )
  expect(screen.getByText(/0 in stock/)).toBeInTheDocument()
})
it('reorders images with the keyboard-accessible primary action', async () => {
  history.replaceState({}, '', '/admin/products/seed-product-shirt/edit')
  const pictures = [
    {
      id: 'seed-image-one',
      path: '/images/one.webp',
      alt: 'One',
      colorId: null,
    },
    {
      id: 'seed-image-two',
      path: '/images/two.webp',
      alt: 'Two',
      colorId: null,
    },
  ]
  api.mockImplementation((url: string, init?: RequestInit) => {
    if (url.includes('metadata')) return response(metadata)
    if (url.includes('/csrf')) return response({ csrfToken: 'test' })
    if (url.endsWith('/images') && init?.method === 'PUT')
      return response({
        data: { ...product, version: 2, images: [pictures[1], pictures[0]] },
      })
    return response({ data: { ...product, images: pictures } })
  })
  render(<Products />)
  const buttons = await screen.findAllByRole('button', { name: 'Make primary' })
  buttons[1]!.focus()
  fireEvent.click(buttons[1]!)
  buttons[1]!.blur()
  expect(await screen.findByText('Images updated.')).toBeInTheDocument()
  await waitFor(() =>
    expect(document.activeElement).toContainElement(screen.getByAltText('Two')),
  )
  const call = api.mock.calls.find(
    ([url, init]) => String(url).endsWith('/images') && init?.method === 'PUT',
  )
  expect(
    JSON.parse(call![1].body).images.map((i: { id: string }) => i.id),
  ).toEqual(['seed-image-two', 'seed-image-one'])
})
it('requires a fresh read after an uncertain image request while preserving edits', async () => {
  history.replaceState({}, '', '/admin/products/seed-product-shirt/edit')
  api.mockImplementation((url: string) =>
    url.endsWith('/images')
      ? Promise.reject(new Error('Connection lost'))
      : response(
          url.includes('metadata')
            ? metadata
            : url.includes('/csrf')
              ? { csrfToken: 'test' }
              : { data: product },
        ),
  )
  render(<Products />)
  fireEvent.change(await screen.findByLabelText('Product name'), {
    target: { value: 'Keep this edit' },
  })
  fireEvent.change(screen.getByLabelText('Image file'), {
    target: { files: [new File(['x'], 'x.png', { type: 'image/png' })] },
  })
  fireEvent.change(screen.getByLabelText('New image alt text'), {
    target: { value: 'Photo' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Upload image' }))
  expect(
    await screen.findByRole('button', { name: 'Refresh product' }),
  ).toBeInTheDocument()
  expect(screen.getByLabelText('Product name')).toHaveValue('Keep this edit')
  fireEvent.click(screen.getByRole('button', { name: 'Refresh product' }))
  expect(await screen.findByText(/Product refreshed/)).toBeInTheDocument()
  expect(screen.getByLabelText('Product name')).toHaveValue('Keep this edit')
})
it('submits variant and product versions when editing and preserves fields on conflict', async () => {
  history.replaceState({}, '', '/admin/products/seed-product-shirt/edit')
  const options = {
    data: {
      ...metadata.data,
      colors: [{ id: 'seed-color-ink', name: 'Ink' }],
      sizes: [{ id: 'seed-size-M', name: 'Medium' }],
    },
  }
  const variant = {
    id: 'seed-variant-shirt',
    version: 4,
    sku: 'SKU-M',
    colorId: 'seed-color-ink',
    sizeId: 'seed-size-M',
    active: true,
    color: { id: 'seed-color-ink', name: 'Ink' },
    size: { name: 'Medium' },
    inventory: { quantity: 7 },
  }
  api.mockImplementation((url: string) =>
    response(
      url.includes('metadata')
        ? options
        : { data: { ...product, version: 3, variants: [variant] } },
    ),
  )
  request.mockRejectedValue(new RequestError('Product changed', 409))
  render(<Products />)
  fireEvent.change(await screen.findByLabelText('Product name'), {
    target: { value: 'Keep my edit' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Edit variant SKU-M' }))
  fireEvent.change(screen.getByLabelText('SKU'), {
    target: { value: 'SKU-NEW' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Save variant' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Product changed')
  expect(request).toHaveBeenCalledWith(
    '/admin/products/seed-product-shirt/variants/seed-variant-shirt',
    expect.objectContaining({ productVersion: 3, version: 4, sku: 'SKU-NEW' }),
    'PATCH',
    'admin',
    true,
  )
  expect(screen.getByLabelText('Product name')).toHaveValue('Keep my edit')
  expect(screen.getByLabelText('SKU')).toHaveValue('SKU-NEW')
})

it('refreshes clean product fields and baseline after an uncertain mutation', async () => {
  history.replaceState({}, '', '/admin/products/seed-product-shirt/edit')
  let reads = 0
  api.mockImplementation((url: string) => {
    if (url.includes('metadata')) return response(metadata)
    if (url.includes('/csrf')) return response({ csrfToken: 'test' })
    if (url.endsWith('/images'))
      return Promise.reject(new Error('Connection lost'))
    return response({
      data:
        ++reads === 1
          ? product
          : { ...product, name: 'Changed elsewhere', version: 2 },
    })
  })
  render(<Products />)
  fireEvent.change(await screen.findByLabelText('Image file'), {
    target: { files: [new File(['x'], 'x.png', { type: 'image/png' })] },
  })
  fireEvent.change(screen.getByLabelText('New image alt text'), {
    target: { value: 'Photo' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Upload image' }))
  fireEvent.click(
    await screen.findByRole('button', { name: 'Refresh product' }),
  )
  expect(await screen.findByText(/Product refreshed/)).toBeInTheDocument()
  expect(screen.getByLabelText('Product name')).toHaveValue('Changed elsewhere')
})

it('protects unsaved variant edits and supports keyboard cancellation', async () => {
  history.replaceState({}, '', '/admin/products/seed-product-shirt/edit')
  const variants = ['INK', 'SAND'].map((name, index) => ({
    id: `seed-variant-${name}`,
    version: 1,
    sku: `SKU-${name}`,
    colorId: `seed-color-${name}`,
    sizeId: 'seed-size-M',
    active: true,
    color: { id: `seed-color-${name}`, name },
    size: { name: 'Medium' },
    inventory: { quantity: index },
  }))
  api.mockImplementation((url: string) =>
    response(
      url.includes('metadata')
        ? {
            data: {
              ...metadata.data,
              colors: variants.map((v) => v.color),
              sizes: [{ id: 'seed-size-M', name: 'Medium' }],
            },
          }
        : { data: { ...product, variants } },
    ),
  )
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  render(<Products />)
  const first = await screen.findByRole('button', {
    name: 'Edit variant SKU-INK',
  })
  fireEvent.click(first)
  expect(screen.getByLabelText('SKU')).toHaveFocus()
  fireEvent.change(screen.getByLabelText('SKU'), {
    target: { value: 'UNSAVED' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Edit variant SKU-SAND' }))
  expect(screen.getByLabelText('SKU')).toHaveValue('UNSAVED')
  fireEvent.keyDown(screen.getByLabelText('SKU'), { key: 'Escape' })
  expect(screen.getByLabelText('SKU')).toHaveValue('UNSAVED')
  confirm.mockReturnValue(true)
  fireEvent.keyDown(screen.getByLabelText('SKU'), { key: 'Escape' })
  expect(first).toHaveFocus()
  expect(
    screen.getByRole('heading', { name: 'Add variant' }),
  ).toBeInTheDocument()
})

it('does not rebase a variant draft onto versions obtained by refresh', async () => {
  history.replaceState({}, '', '/admin/products/seed-product-shirt/edit')
  const variant = {
    id: 'seed-variant-shirt',
    version: 1,
    sku: 'SKU-M',
    colorId: 'seed-color-ink',
    sizeId: 'seed-size-M',
    active: true,
    color: { id: 'seed-color-ink', name: 'Ink' },
    size: { name: 'Medium' },
    inventory: { quantity: 0 },
  }
  let reads = 0
  api.mockImplementation((url: string) => {
    if (url.includes('metadata'))
      return response({
        data: {
          ...metadata.data,
          colors: [variant.color],
          sizes: [{ id: 'seed-size-M', name: 'Medium' }],
        },
      })
    return response({
      data: {
        ...product,
        version: ++reads === 1 ? 1 : 2,
        variants: [{ ...variant, version: reads === 1 ? 1 : 2 }],
      },
    })
  })
  request.mockRejectedValue(new RequestError('Product changed', 409))
  render(<Products />)
  fireEvent.click(
    await screen.findByRole('button', { name: 'Edit variant SKU-M' }),
  )
  fireEvent.change(screen.getByLabelText('SKU'), {
    target: { value: 'UNSAVED' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Save variant' }))
  fireEvent.click(
    await screen.findByRole('button', { name: 'Refresh product' }),
  )
  await screen.findByText(/Product refreshed/)
  expect(screen.getByLabelText('SKU')).toHaveValue('UNSAVED')
  fireEvent.click(screen.getByRole('button', { name: 'Save variant' }))
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2))
  expect(request.mock.calls[1]![1]).toMatchObject({
    productVersion: 1,
    version: 1,
    sku: 'UNSAVED',
  })
})

it('focuses and describes the first invalid variant field', async () => {
  history.replaceState({}, '', '/admin/products/seed-product-shirt/edit')
  api.mockImplementation((url: string) =>
    response(url.includes('metadata') ? metadata : { data: product }),
  )
  render(<Products />)
  fireEvent.click(await screen.findByRole('button', { name: 'Add variant' }))
  expect(screen.getByLabelText('SKU')).toHaveFocus()
  expect(screen.getByLabelText('SKU')).toHaveAttribute('aria-invalid', 'true')
  expect(screen.getByLabelText('SKU')).toHaveAccessibleDescription(/valid SKU/)
  expect(screen.getByLabelText('Color')).toHaveAttribute(
    'aria-invalid',
    'false',
  )
})

it('keeps image alt edits tied to their original product version after refresh', async () => {
  history.replaceState({}, '', '/admin/products/seed-product-shirt/edit')
  const image = {
    id: 'seed-image-shirt',
    path: '/images/shirt.webp',
    alt: 'Original',
    colorId: null,
  }
  let reads = 0
  api.mockImplementation((url: string) => {
    if (url.includes('metadata')) return response(metadata)
    if (url.includes('/csrf')) return response({ csrfToken: 'test' })
    if (url.endsWith('/images'))
      return response({ error: 'Product changed' }, 409)
    reads++
    return response({
      data: {
        ...product,
        version: reads === 1 ? 1 : 2,
        images: [{ ...image, alt: reads === 1 ? 'Original' : 'Other editor' }],
      },
    })
  })
  render(<Products />)
  const alt = await screen.findByLabelText('Alt text')
  fireEvent.change(alt, { target: { value: 'Unsaved alt' } })
  fireEvent.blur(alt)
  fireEvent.click(
    await screen.findByRole('button', { name: 'Refresh product' }),
  )
  await screen.findByText(/Product refreshed/)
  expect(screen.getByLabelText('Alt text')).toHaveValue('Unsaved alt')
  fireEvent.blur(screen.getByLabelText('Alt text'))
  await waitFor(() =>
    expect(
      api.mock.calls.filter(([url]) => String(url).endsWith('/images')),
    ).toHaveLength(2),
  )
  const calls = api.mock.calls.filter(([url]) =>
    String(url).endsWith('/images'),
  )
  expect(JSON.parse(calls[1]![1].body).version).toBe(1)
})

it('protects a new variant draft when switching, cancelling, escaping and leaving', async () => {
  history.replaceState({}, '', '/admin/products/seed-product-shirt/edit')
  const variant = {
    id: 'seed-variant-shirt',
    version: 1,
    sku: 'SKU-M',
    colorId: 'seed-color-ink',
    sizeId: 'seed-size-M',
    active: true,
    color: { id: 'seed-color-ink', name: 'Ink' },
    size: { name: 'Medium' },
    inventory: { quantity: 0 },
  }
  api.mockImplementation((url: string) =>
    response(
      url.includes('metadata')
        ? {
            data: {
              ...metadata.data,
              colors: [variant.color],
              sizes: [{ id: 'seed-size-M', name: 'Medium' }],
            },
          }
        : { data: { ...product, variants: [variant] } },
    ),
  )
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  render(<Products />)
  fireEvent.change(await screen.findByLabelText('SKU'), {
    target: { value: 'NEW-SKU' },
  })
  const unload = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(unload)
  expect(unload.defaultPrevented).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Edit variant SKU-M' }))
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  fireEvent.keyDown(screen.getByLabelText('SKU'), { key: 'Escape' })
  expect(confirm).toHaveBeenCalledTimes(3)
  expect(screen.getByLabelText('SKU')).toHaveValue('NEW-SKU')
  confirm.mockReturnValue(true)
  fireEvent.keyDown(screen.getByLabelText('SKU'), { key: 'Escape' })
  expect(screen.getByLabelText('SKU')).toHaveValue('')
  const cleanUnload = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(cleanUnload)
  expect(cleanUnload.defaultPrevented).toBe(false)
})

it('tracks all new variant fields and clears the draft only after successful creation', async () => {
  history.replaceState({}, '', '/admin/products/seed-product-shirt/edit')
  const options = {
    data: {
      ...metadata.data,
      colors: [{ id: 'seed-color-ink', name: 'Ink' }],
      sizes: [{ id: 'seed-size-M', name: 'Medium' }],
    },
  }
  api.mockImplementation((url: string) =>
    response(url.includes('metadata') ? options : { data: product }),
  )
  request.mockResolvedValue({ data: {} })
  render(<Products />)
  const active = await screen.findByLabelText('Active')
  fireEvent.click(active)
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
  fireEvent.click(active)
  expect(
    screen.queryByRole('button', { name: 'Cancel' }),
  ).not.toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('SKU'), {
    target: { value: 'NEW-SKU' },
  })
  fireEvent.change(screen.getByLabelText('Color'), {
    target: { value: 'seed-color-ink' },
  })
  fireEvent.change(screen.getByLabelText('Size'), {
    target: { value: 'seed-size-M' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Add variant' }))
  await screen.findByText('Variant updated.')
  await waitFor(() => expect(screen.getByLabelText('SKU')).toHaveValue(''))
  expect(
    screen.queryByRole('button', { name: 'Cancel' }),
  ).not.toBeInTheDocument()
})

it('preserves a new variant draft after an interrupted request', async () => {
  history.replaceState({}, '', '/admin/products/seed-product-shirt/edit')
  const options = {
    data: {
      ...metadata.data,
      colors: [{ id: 'seed-color-ink', name: 'Ink' }],
      sizes: [{ id: 'seed-size-M', name: 'Medium' }],
    },
  }
  api.mockImplementation((url: string) =>
    response(url.includes('metadata') ? options : { data: product }),
  )
  request.mockRejectedValue(new Error('Connection lost'))
  render(<Products />)
  fireEvent.change(await screen.findByLabelText('SKU'), {
    target: { value: 'NEW-SKU' },
  })
  fireEvent.change(screen.getByLabelText('Color'), {
    target: { value: 'seed-color-ink' },
  })
  fireEvent.change(screen.getByLabelText('Size'), {
    target: { value: 'seed-size-M' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Add variant' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Connection lost')
  expect(screen.getByLabelText('SKU')).toHaveValue('NEW-SKU')
  expect(screen.getByLabelText('Color')).toHaveValue('seed-color-ink')
  expect(screen.getByLabelText('Size')).toHaveValue('seed-size-M')
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
})

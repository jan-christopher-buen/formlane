import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Inventory } from './Inventory'
import { RequestError } from '../auth/AuthProvider'
const api = vi.fn(),
  request = vi.fn()
vi.mock('../auth/AuthProvider', async (original) => ({
  ...(await original<typeof import('../auth/AuthProvider')>()),
  useAuth: () => ({
    customer: { id: 'admin' },
    authenticatedFetch: api,
    request,
  }),
}))
const item = {
  quantity: 3,
  version: 1,
  variant: {
    id: 'variant',
    sku: 'SKU-1',
    active: true,
    color: { id: 'color', name: 'Sand' },
    size: { name: 'M' },
    product: {
      name: 'Shirt',
      status: 'ACTIVE',
      category: { id: 'category', name: 'Women' },
      images: [],
    },
  },
}
const pagination = { page: 1, totalPages: 1, total: 1 }
const response = (data: unknown) =>
  Promise.resolve({ ok: true, status: 200, json: async () => data })
afterEach(() => {
  vi.clearAllMocks()
  vi.restoreAllMocks()
  sessionStorage.clear()
  history.replaceState({}, '', '/')
})
it('renders inventory and persists stock filters', async () => {
  history.replaceState({}, '', '/admin/inventory')
  api.mockImplementation((url: string) =>
    response(
      url.includes('metadata')
        ? { data: { categories: [] } }
        : { data: [item], pagination, summary: { inStock: 0, low: 1, out: 0 } },
    ),
  )
  render(<Inventory />)
  expect(await screen.findByText('Shirt')).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Stock'), { target: { value: 'low' } })
  expect(location.search).toBe('?stock=low')
})
it('retries uncertain adjustments with the identical idempotency key and payload', async () => {
  history.replaceState({}, '', '/admin/inventory')
  api.mockImplementation((url: string) =>
    response(
      url.includes('metadata')
        ? { data: { categories: [] } }
        : url.includes('/variant?')
          ? { data: item, movements: [], pagination }
          : {
              data: [item],
              pagination,
              summary: { inStock: 0, low: 1, out: 0 },
            },
    ),
  )
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  request.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce({
    data: { inventory: { quantity: 5, version: 2 }, replayed: true },
  })
  render(<Inventory />)
  fireEvent.click(await screen.findByRole('button', { name: 'Adjust stock' }))
  await screen.findByText(/Current stock/)
  fireEvent.change(screen.getByLabelText('Quantity'), {
    target: { value: '2' },
  })
  fireEvent.change(screen.getByLabelText('Reason'), {
    target: { value: 'Restock' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Save adjustment' }))
  fireEvent.click(
    await screen.findByRole('button', { name: 'Retry adjustment' }),
  )
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2))
  expect(request.mock.calls[1]?.[1]).toEqual(request.mock.calls[0]?.[1])
  expect(await screen.findByText('Stock adjustment saved.')).toBeInTheDocument()
})
it('preserves a draft on conflict and requires review of fresh stock', async () => {
  history.replaceState({}, '', '/admin/inventory')
  let fresh = false
  api.mockImplementation((url: string) =>
    response(
      url.includes('metadata')
        ? { data: { categories: [] } }
        : url.includes('/variant?')
          ? {
              data: fresh ? { ...item, quantity: 4, version: 2 } : item,
              movements: [],
              pagination,
            }
          : {
              data: [item],
              pagination,
              summary: { inStock: 0, low: 1, out: 0 },
            },
    ),
  )
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  request.mockImplementationOnce(() => {
    fresh = true
    return Promise.reject(new RequestError('Conflict', 409))
  })
  render(<Inventory />)
  fireEvent.click(await screen.findByRole('button', { name: 'Adjust stock' }))
  await screen.findByText(/Current stock/)
  fireEvent.change(screen.getByLabelText('Quantity'), {
    target: { value: '2' },
  })
  fireEvent.change(screen.getByLabelText('Reason'), {
    target: { value: 'Count' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Save adjustment' }))
  expect(await screen.findByText(/Current stock is 4/)).toBeInTheDocument()
  expect(screen.getByLabelText('Quantity')).toHaveValue(2)
  expect(screen.getByLabelText('Reason')).toHaveValue('Count')
  expect(screen.getByRole('button', { name: 'Save adjustment' })).toBeDisabled()
})
it('keeps a draft when Escape is cancelled and restores focus after discard', async () => {
  history.replaceState({}, '', '/admin/inventory')
  api.mockImplementation((url: string) =>
    response(
      url.includes('metadata')
        ? { data: { categories: [] } }
        : url.includes('/variant?')
          ? { data: item, movements: [], pagination }
          : {
              data: [item],
              pagination,
              summary: { inStock: 0, low: 1, out: 0 },
            },
    ),
  )
  const confirm = vi
    .spyOn(window, 'confirm')
    .mockReturnValueOnce(false)
    .mockReturnValueOnce(true)
  render(<Inventory />)
  const opener = await screen.findByRole('button', { name: 'Adjust stock' })
  fireEvent.click(opener)
  const quantity = await screen.findByLabelText('Quantity')
  fireEvent.change(quantity, { target: { value: '2' } })
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(quantity).toHaveValue(2)
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(confirm).toHaveBeenCalledTimes(2)
  await waitFor(() => expect(opener).toHaveFocus())
})

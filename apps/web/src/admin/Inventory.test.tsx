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
  fireEvent.click(
    await screen.findByRole('button', { name: /Adjust stock for/ }),
  )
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
    return Promise.reject(
      new RequestError('Inventory changed. Refresh and retry.', 409),
    )
  })
  render(<Inventory />)
  fireEvent.click(
    await screen.findByRole('button', { name: /Adjust stock for/ }),
  )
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
  const opener = await screen.findByRole('button', { name: /Adjust stock for/ })
  fireEvent.click(opener)
  const quantity = await screen.findByLabelText('Quantity')
  fireEvent.change(quantity, { target: { value: '2' } })
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(quantity).toHaveValue(2)
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(confirm).toHaveBeenCalledTimes(2)
  await waitFor(() => expect(opener).toHaveFocus())
})
it('keeps the starting version when history reveals a concurrent change', async () => {
  history.replaceState({}, '', '/admin/inventory')
  api.mockImplementation((url: string) =>
    response(
      url.includes('metadata')
        ? { data: { categories: [] } }
        : url.includes('/variant?')
          ? {
              data: url.includes('page=2')
                ? { ...item, quantity: 5, version: 2 }
                : item,
              movements: [],
              pagination: {
                ...pagination,
                page: url.includes('page=2') ? 2 : 1,
                totalPages: 2,
              },
            }
          : {
              data: [item],
              pagination,
              summary: { inStock: 0, low: 1, out: 0 },
            },
    ),
  )
  render(<Inventory />)
  fireEvent.click(
    await screen.findByRole('button', { name: /Adjust stock for/ }),
  )
  const quantity = await screen.findByLabelText('Quantity')
  fireEvent.change(quantity, { target: { value: '2' } })
  fireEvent.change(screen.getByLabelText('Reason'), {
    target: { value: 'Count' },
  })
  fireEvent.click(screen.getAllByRole('button', { name: 'Next' }).at(-1)!)
  expect(await screen.findByText(/Current stock is 5/)).toBeInTheDocument()
  expect(quantity).toHaveValue(2)
  expect(screen.getByRole('button', { name: 'Save adjustment' })).toBeDisabled()
  expect(request).not.toHaveBeenCalled()
})
it('shows an immediate error instead of a negative preview', async () => {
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
  render(<Inventory />)
  fireEvent.click(
    await screen.findByRole('button', { name: /Adjust stock for/ }),
  )
  await screen.findByLabelText('Quantity')
  fireEvent.change(screen.getByLabelText('Adjustment type'), {
    target: { value: 'remove' },
  })
  fireEvent.change(screen.getByLabelText('Quantity'), {
    target: { value: '4' },
  })
  expect(
    screen.getByText('Removal exceeds the available stock.'),
  ).toBeInTheDocument()
  expect(screen.getByLabelText('Quantity')).toHaveAttribute(
    'aria-invalid',
    'true',
  )
  expect(screen.queryByText('-1 units')).not.toBeInTheDocument()
})
it('blocks replacement requests if saved recovery data is corrupted', async () => {
  sessionStorage.setItem('formlane-inventory-intent:admin:variant', '{bad json')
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
  render(<Inventory />)
  fireEvent.click(
    await screen.findByRole('button', { name: /Adjust stock for/ }),
  )
  expect(
    await screen.findByText(/could not be safely recovered/),
  ).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Save adjustment' })).toBeDisabled()
  expect(
    sessionStorage.getItem('formlane-inventory-intent:admin:variant'),
  ).toBe('{bad json')
})
it('retains the same pending request across expired sessions and remounts', async () => {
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
  request
    .mockRejectedValueOnce(new RequestError('Expired', 401))
    .mockResolvedValueOnce({
      data: { inventory: { quantity: 4, version: 2 }, replayed: true },
    })
  const view = render(<Inventory />)
  fireEvent.click(
    await screen.findByRole('button', { name: /Adjust stock for/ }),
  )
  fireEvent.change(await screen.findByLabelText('Quantity'), {
    target: { value: '1' },
  })
  fireEvent.change(screen.getByLabelText('Reason'), {
    target: { value: 'Restock' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Save adjustment' }))
  await screen.findByText(/session or administrator access/)
  const original = request.mock.calls[0]?.[1]
  view.unmount()
  render(<Inventory />)
  fireEvent.click(
    await screen.findByRole('button', { name: /Adjust stock for/ }),
  )
  fireEvent.click(
    await screen.findByRole('button', { name: 'Retry adjustment' }),
  )
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2))
  expect(request.mock.calls[1]?.[1]).toEqual(original)
})
it('blocks adjustments if browser storage cannot be read', async () => {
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
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw Error('storage unavailable')
  })
  render(<Inventory />)
  fireEvent.click(
    await screen.findByRole('button', { name: /Adjust stock for/ }),
  )
  expect(
    await screen.findByText(/could not be safely recovered/),
  ).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Save adjustment' })).toBeDisabled()
})
it('does not load another administrator’s pending request', async () => {
  sessionStorage.setItem('formlane-inventory-intent:other:variant', '{corrupt')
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
  render(<Inventory />)
  fireEvent.click(
    await screen.findByRole('button', { name: /Adjust stock for/ }),
  )
  await screen.findByLabelText('Quantity')
  expect(
    screen.queryByText(/could not be safely recovered/),
  ).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Save adjustment' })).toBeEnabled()
})
it('does not replace newer stock with an older history response', async () => {
  api.mockImplementation((url: string) =>
    response(
      url.includes('metadata')
        ? { data: { categories: [] } }
        : url.includes('/variant?')
          ? {
              data: url.includes('page=2')
                ? { ...item, quantity: 10, version: 2 }
                : { ...item, version: 3 },
              movements: [],
              pagination: {
                ...pagination,
                page: url.includes('page=2') ? 2 : 1,
                totalPages: 2,
              },
            }
          : {
              data: [item],
              pagination,
              summary: { inStock: 0, low: 1, out: 0 },
            },
    ),
  )
  render(<Inventory />)
  fireEvent.click(
    await screen.findByRole('button', { name: /Adjust stock for/ }),
  )
  fireEvent.change(await screen.findByLabelText('Quantity'), {
    target: { value: '1' },
  })
  fireEvent.change(screen.getByLabelText('Reason'), {
    target: { value: 'Count' },
  })
  fireEvent.click(screen.getAllByRole('button', { name: 'Next' }).at(-1)!)
  await screen.findByText('Page 2 of 2')
  expect(screen.queryByText(/Current stock is 10/)).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Save adjustment' })).toBeEnabled()
})
it('warns before an addition overflows the inventory limit', async () => {
  const maximum = { ...item, quantity: 2147483647 }
  api.mockImplementation((url: string) =>
    response(
      url.includes('metadata')
        ? { data: { categories: [] } }
        : url.includes('/variant?')
          ? { data: maximum, movements: [], pagination }
          : {
              data: [maximum],
              pagination,
              summary: { inStock: 1, low: 0, out: 0 },
            },
    ),
  )
  render(<Inventory />)
  fireEvent.click(
    await screen.findByRole('button', { name: /Adjust stock for/ }),
  )
  fireEvent.change(await screen.findByLabelText('Quantity'), {
    target: { value: '1' },
  })
  expect(
    screen.getByText('The resulting stock exceeds the maximum quantity.'),
  ).toBeInTheDocument()
  expect(screen.queryByText('2147483648 units')).not.toBeInTheDocument()
})
it('does not send an adjustment when saving recovery data fails', async () => {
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
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw Error('storage unavailable')
  })
  render(<Inventory />)
  fireEvent.click(
    await screen.findByRole('button', { name: /Adjust stock for/ }),
  )
  fireEvent.change(await screen.findByLabelText('Quantity'), {
    target: { value: '1' },
  })
  fireEvent.change(screen.getByLabelText('Reason'), {
    target: { value: 'Count' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Save adjustment' }))
  expect(
    await screen.findByText(/Unable to safely save this request/),
  ).toBeInTheDocument()
  expect(request).not.toHaveBeenCalled()
  expect(screen.getByLabelText('Quantity')).toHaveValue(1)
})
it('retains an unresolved key when the server reports an idempotency conflict', async () => {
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
  request.mockRejectedValueOnce(
    new RequestError(
      'Idempotency key already used for a different adjustment.',
      409,
    ),
  )
  render(<Inventory />)
  fireEvent.click(
    await screen.findByRole('button', { name: /Adjust stock for/ }),
  )
  fireEvent.change(await screen.findByLabelText('Quantity'), {
    target: { value: '1' },
  })
  fireEvent.change(screen.getByLabelText('Reason'), {
    target: { value: 'Count' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Save adjustment' }))
  expect(await screen.findByText(/request key conflicts/)).toBeInTheDocument()
  expect(
    sessionStorage.getItem('formlane-inventory-intent:admin:variant'),
  ).not.toBeNull()
  expect(
    screen.getByRole('button', { name: 'Retry adjustment' }),
  ).toBeInTheDocument()
})
it('clears a previous success when a new draft starts and fails', async () => {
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
  request
    .mockResolvedValueOnce({
      data: { inventory: { quantity: 5, version: 2 }, replayed: false },
    })
    .mockRejectedValueOnce(new Error('network'))
  render(<Inventory />)
  fireEvent.click(
    await screen.findByRole('button', { name: /Adjust stock for/ }),
  )
  fireEvent.change(await screen.findByLabelText('Quantity'), {
    target: { value: '2' },
  })
  fireEvent.change(screen.getByLabelText('Reason'), {
    target: { value: 'Restock' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Save adjustment' }))
  expect(await screen.findByText('Stock adjustment saved.')).toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Quantity'), {
    target: { value: '1' },
  })
  expect(screen.queryByText('Stock adjustment saved.')).not.toBeInTheDocument()
  fireEvent.change(screen.getByLabelText('Reason'), {
    target: { value: 'Count' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Save adjustment' }))
  expect(await screen.findByText(/result is uncertain/)).toBeInTheDocument()
  expect(screen.queryByText('Stock adjustment saved.')).not.toBeInTheDocument()
})
it('does not show stale success when refreshing stock fails', async () => {
  let detailRequests = 0
  api.mockImplementation((url: string) => {
    if (url.includes('metadata')) return response({ data: { categories: [] } })
    if (url.includes('/variant?')) {
      detailRequests++
      return detailRequests === 1
        ? response({ data: item, movements: [], pagination })
        : Promise.reject(new Error('Unable to refresh stock.'))
    }
    return response({
      data: [item],
      pagination,
      summary: { inStock: 0, low: 1, out: 0 },
    })
  })
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  request.mockResolvedValueOnce({
    data: { inventory: { quantity: 4, version: 2 }, replayed: false },
  })
  render(<Inventory />)
  fireEvent.click(
    await screen.findByRole('button', { name: /Adjust stock for/ }),
  )
  fireEvent.change(await screen.findByLabelText('Quantity'), {
    target: { value: '1' },
  })
  fireEvent.change(screen.getByLabelText('Reason'), {
    target: { value: 'Count' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Save adjustment' }))
  expect(
    await screen.findByText('Unable to refresh stock.'),
  ).toBeInTheDocument()
  expect(screen.queryByText('Stock adjustment saved.')).not.toBeInTheDocument()
})

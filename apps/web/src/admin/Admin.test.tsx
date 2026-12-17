import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Admin } from './Admin'

const api = vi.fn()
vi.mock('../auth/AuthProvider', () => ({
  useAuth: () => ({
    customer: { id: 'admin', firstName: 'Jamie' },
    authenticatedFetch: api,
    logout: vi.fn(),
  }),
}))
const dashboard = {
  status: 200,
  identity: { id: 'admin', firstName: 'Jamie' },
  range: { from: '2026-01-01', to: '2026-01-01' },
  totals: {
    sales: '0',
    average: '0',
    count: 0,
    lowStockCount: 0,
    outOfStockCount: 1,
  },
  daily: [{ date: '2026-01-01', sales: '0' }],
  stock: [],
  recent: [],
}
function response(body: unknown, status = 200) {
  return Promise.resolve({ ok: status === 200, status, json: async () => body })
}
afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  history.replaceState({}, '', '/')
})
it('renders empty analytics and accessible daily data', async () => {
  history.replaceState({}, '', '/admin')
  api.mockImplementation(() => response(dashboard))
  render(<Admin />)
  expect(
    await screen.findByText('No orders in this period.'),
  ).toBeInTheDocument()
  expect(screen.getByText('No low-stock variants.')).toBeInTheDocument()
  expect(screen.getByText('1 out of stock')).toBeInTheDocument()
  fireEvent.click(screen.getByText('View daily sales data'))
  expect(screen.getAllByText('2026-01-01').length).toBeGreaterThan(0)
})
it('shows forbidden and allows retry after a failed request', async () => {
  history.replaceState({}, '', '/admin')
  api
    .mockImplementationOnce(() => response({}, 500))
    .mockImplementationOnce(() => response({}, 403))
  render(<Admin />)
  fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))
  expect(
    await screen.findByRole('heading', { name: 'Access denied' }),
  ).toBeInTheDocument()
})
it('opens the mobile drawer and restores focus on Escape', async () => {
  history.replaceState({}, '', '/admin')
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  api.mockImplementation(() => response(dashboard))
  render(<Admin />)
  await screen.findByText('No orders in this period.')
  const toggle = screen.getByRole('button', { name: 'Toggle navigation' })
  fireEvent.click(toggle)
  expect(
    screen.getByRole('dialog', { name: 'Admin navigation' }),
  ).toBeInTheDocument()
  fireEvent.keyDown(document, { key: 'Escape' })
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(toggle).toHaveFocus()
})
it('ignores a stale response after browser history changes the date filter', async () => {
  history.replaceState({}, '', '/admin')
  let resolveOld!: (value: unknown) => void
  const pending = new Promise((resolve) => {
    resolveOld = resolve
  })
  api
    .mockImplementationOnce(() => response(dashboard))
    .mockImplementationOnce(() => pending)
    .mockImplementationOnce(() => response(dashboard))
  render(<Admin />)
  const select = await screen.findByRole('combobox', {
    name: 'Sales date range',
  })
  fireEvent.change(select, { target: { value: '30' } })
  history.replaceState({}, '', '/admin')
  fireEvent.popState(window)
  expect(
    await screen.findByText('No orders in this period.'),
  ).toBeInTheDocument()
  resolveOld({
    ok: true,
    status: 200,
    json: async () => ({
      ...dashboard,
      totals: { ...dashboard.totals, sales: '999999' },
    }),
  })
  await Promise.resolve()
  expect(screen.queryByText('₱9,999.99')).not.toBeInTheDocument()
})
it('does not reload or add history for repeated custom date submissions and responds to history changes', async () => {
  history.replaceState({}, '', '/admin?from=2026-01-01&to=2026-01-01')
  api.mockImplementation(() => response(dashboard))
  render(<Admin />)
  await screen.findByText('No orders in this period.')
  const calls = api.mock.calls.length,
    length = history.length
  fireEvent.click(screen.getByRole('button', { name: 'Apply dates' }))
  fireEvent.click(screen.getByRole('button', { name: 'Apply dates' }))
  expect(api).toHaveBeenCalledTimes(calls)
  expect(history.length).toBe(length)
  expect(screen.queryByText('Loading admin data…')).not.toBeInTheDocument()
  fireEvent.change(screen.getByRole('combobox', { name: 'Sales date range' }), {
    target: { value: '30' },
  })
  await screen.findByText('No orders in this period.')
  expect(location.search).toBe('?preset=30')
  history.replaceState({}, '', '/admin?from=2026-01-01&to=2026-01-01')
  fireEvent.popState(window)
  await screen.findByText('No orders in this period.')
  expect(
    screen.getByRole('combobox', { name: 'Sales date range' }),
  ).toHaveValue('custom')
  history.replaceState({}, '', '/admin?preset=30')
  fireEvent.popState(window)
  await screen.findByText('No orders in this period.')
  expect(
    screen.getByRole('combobox', { name: 'Sales date range' }),
  ).toHaveValue('30')
})
it('handles malformed dashboard and activity responses with a retry', async () => {
  history.replaceState({}, '', '/admin')
  api
    .mockImplementationOnce(() =>
      response({ ...dashboard, totals: { ...dashboard.totals, sales: 'bad' } }),
    )
    .mockImplementationOnce(() => response(dashboard))
  const { unmount } = render(<Admin />)
  fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))
  await screen.findByText('No orders in this period.')
  unmount()
  history.replaceState({}, '', '/admin/activity')
  api.mockImplementationOnce(() =>
    response({ data: [], pagination: { page: 'bad' } }),
  )
  render(<Admin />)
  expect(
    await screen.findByRole('heading', { name: 'Unable to load admin data' }),
  ).toBeInTheDocument()
})
it('exposes named collapsed navigation and the F monogram', async () => {
  history.replaceState({}, '', '/admin')
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  api.mockImplementation(() => response(dashboard))
  render(<Admin />)
  await screen.findByText('No orders in this period.')
  fireEvent.click(screen.getByRole('button', { name: 'Toggle navigation' }))
  expect(
    screen.getByRole('button', { name: 'Toggle navigation' }),
  ).toHaveAttribute('aria-expanded', 'false')
  expect(screen.getByRole('link', { name: 'Dashboard' })).toHaveAttribute(
    'data-tooltip',
    'Dashboard',
  )
  expect(screen.getByLabelText('Formlane')).toHaveTextContent('F')
})
it('canonicalizes earlier 30-day bookmark URLs into a rolling preset', async () => {
  history.replaceState({}, '', '/admin?from=2026-01-01&to=2026-01-30&preset=30')
  api.mockImplementation(() => response(dashboard))
  render(<Admin />)
  await screen.findByText('No orders in this period.')
  expect(location.search).toBe('?preset=30')
  expect(api.mock.calls[0]![0]).toBe('/api/auth/admin/dashboard?preset=30')
})

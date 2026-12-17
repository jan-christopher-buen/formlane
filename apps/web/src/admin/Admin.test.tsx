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

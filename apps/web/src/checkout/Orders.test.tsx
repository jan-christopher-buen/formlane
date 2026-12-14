import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { App } from '../App'
const reference = 'FL-AAAAAAAAAAAAAAAAAAAAAAAA'
const item = {
  variantId: 'v1',
  productName: 'Cotton Shirt',
  productSlug: 'shirt',
  sku: 'SKU',
  color: 'Sand',
  size: 'M',
  imagePath: '/shirt.jpg',
  imageAlt: 'Shirt',
  quantity: 2,
  unitPrice: 10000,
  lineTotal: 20000,
}
const order = {
  reference,
  fullName: 'Mika Santos',
  email: 'mika@example.test',
  mobile: '09170000000',
  street: '24 Acacia',
  barangay: 'Central',
  city: 'Quezon City',
  region: 'Metro Manila',
  postalCode: '1100',
  items: [item],
  subtotal: 20000,
  discountAmount: 0,
  shipping: 12000,
  total: 32000,
  discountCode: null,
  status: 'CONFIRMED',
  paymentStatus: 'SIMULATED',
  createdAt: '2026-12-12T17:30:00.000Z',
  history: [{ status: 'CONFIRMED', createdAt: '2026-12-12T17:30:00.000Z' }],
}
function setup(fail = false) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === '/api/auth/session')
        return {
          ok: true,
          json: async () => ({
            customer: {
              id: 'one',
              firstName: 'Mika',
              email: 'mika@example.test',
            },
          }),
        }
      if (url === '/api/auth/shopping')
        return {
          ok: true,
          json: async () => ({ version: 0, cart: [], wishlist: [] }),
        }
      if (url.startsWith('/api/auth/orders?'))
        return fail
          ? { ok: false }
          : {
              ok: true,
              json: async () => ({
                data: [order],
                pagination: { page: 1, totalPages: 2, total: 11 },
              }),
            }
      if (url.startsWith('/api/auth/orders/'))
        return { ok: true, json: async () => order }
      throw new Error('Unexpected request')
    }),
  )
}
afterEach(() => {
  vi.unstubAllGlobals()
  window.history.replaceState({}, '', '/')
  localStorage.clear()
})
it('lists owned orders with Manila dates and pagination', async () => {
  window.history.replaceState({}, '', '/account/orders')
  setup()
  render(<App />)
  expect(await screen.findByText(/Order FL-AAAA/)).toBeInTheDocument()
  expect(screen.getByText(/Dec 13, 2026/)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'View order' })).toHaveAttribute(
    'href',
    `/account/orders/${reference}`,
  )
  expect(screen.getByRole('link', { name: 'Next' })).toHaveAttribute(
    'href',
    '/account/orders?page=2',
  )
})
it('shows purchase snapshots on direct detail navigation', async () => {
  window.history.replaceState({}, '', `/account/orders/${reference}`)
  setup()
  render(<App />)
  expect(
    (await screen.findByRole('heading', { name: 'Delivery address' }))
      .parentElement,
  ).toHaveTextContent('24 Acacia')
  expect(screen.getAllByText('Cotton Shirt').length).toBeGreaterThan(0)
  expect(
    screen.getByText(/simulated; no real payment taken/),
  ).toBeInTheDocument()
})
it('shows a retry state for an unavailable history', async () => {
  window.history.replaceState({}, '', '/account/orders')
  setup(true)
  render(<App />)
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Could not load your orders',
  )
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
})

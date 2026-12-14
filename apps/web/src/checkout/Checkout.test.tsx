import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { App } from '../App'
const customer = {
  id: 'customer-checkout',
  firstName: 'Mika',
  email: 'mika@example.test',
}
const item = {
  variantId: 'v1',
  productName: 'Cotton Shirt',
  productSlug: 'shirt',
  sku: 'shirt-m',
  color: 'Sand',
  size: 'M',
  imagePath: null,
  imageAlt: null,
  quantity: 1,
  unitPrice: 228000,
  lineTotal: 228000,
}
function mockApi(
  options: {
    signedIn?: boolean
    pending?: boolean
    failOrder?: boolean
    conflict?: boolean
    status?: string
    conflictCode?: string
  } = {},
) {
  const calls = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/auth/session')
      return {
        ok: true,
        json: async () => ({
          customer: options.signedIn === false ? null : customer,
        }),
      }
    if (url === '/api/auth/csrf')
      return { ok: true, json: async () => ({ csrfToken: 'csrf' }) }
    if (url === '/api/auth/shopping')
      return {
        ok: true,
        json: async () => ({
          wishlist: [],
          cart: [{ variantId: 'v1', quantity: 1 }],
          version: 1,
        }),
      }
    if (url === '/api/cart/validate')
      return {
        ok: true,
        json: async () => ({
          data: [
            {
              variantId: 'v1',
              quantity: 1,
              status: 'available',
              product: {
                name: 'Cotton Shirt',
                slug: 'shirt',
                price: 228000,
                image: null,
              },
              color: 'Sand',
              size: 'M',
              lineTotal: 228000,
            },
          ],
          subtotal: 228000,
          currency: 'PHP',
        }),
      }
    if (url === '/api/auth/checkout/preview') {
      const code = JSON.parse(String(init?.body)).discountCode
      return {
        ok: true,
        json: async () => ({
          version: 1,
          quoteHash: 'a'.repeat(64),
          items: [item],
          subtotal: 228000,
          shipping: 0,
          discountAmount: code ? 22800 : 0,
          total: code ? 205200 : 228000,
          discountCode: code,
          currency: 'PHP',
        }),
      }
    }
    if (url === '/api/auth/checkout/recovery')
      return { ok: true, json: async () => ({ status: 'missing' }) }
    if (url === '/api/auth/checkout/abandon')
      return { ok: true, json: async () => ({ status: 'abandoned' }) }
    if (url.startsWith('/api/auth/orders/'))
      return {
        ok: true,
        json: async () => ({
          reference: 'FL-AAAAAAAAAAAAAAAAAAAAAAAA',
          fullName: 'Mika Santos',
          email: customer.email,
          mobile: '09170000000',
          street: '24 Acacia',
          barangay: 'Central',
          city: 'Quezon City',
          region: 'Metro Manila',
          postalCode: '1100',
          items: [item],
          subtotal: 228000,
          discountAmount: 0,
          shipping: 0,
          total: 228000,
          discountCode: null,
          status: options.status ?? 'CONFIRMED',
          paymentStatus: 'SIMULATED',
          history: [
            { status: 'CONFIRMED', createdAt: '2026-12-13T00:00:00.000Z' },
          ],
        }),
      }
    if (url === '/api/auth/checkout/orders' && options.pending)
      return await new Promise(() => {})
    if (url === '/api/auth/checkout/orders' && options.failOrder)
      throw new Error('Connection lost')
    if (url === '/api/auth/checkout/orders' && options.conflict)
      return {
        ok: false,
        status: 409,
        json: async () => ({
          error: 'Your checkout changed. Review your order again.',
          code: options.conflictCode ?? 'CHECKOUT_STALE',
        }),
      }
    throw new Error(`Unexpected ${url}`)
  })
  vi.stubGlobal('fetch', calls)
  vi.stubGlobal('scrollTo', vi.fn())
  return calls
}
afterEach(() => {
  localStorage.clear()
  window.history.replaceState({}, '', '/')
  vi.unstubAllGlobals()
})
it('requires an account to open checkout', async () => {
  window.history.replaceState({}, '', '/checkout')
  mockApi({ signedIn: false })
  render(<App />)
  expect(await screen.findByRole('link', { name: 'Sign in' })).toHaveAttribute(
    'href',
    '/sign-in?returnTo=%2Fcheckout',
  )
})
it('validates delivery, applies and removes discounts, and retains entries when editing review', async () => {
  window.history.replaceState({}, '', '/checkout')
  mockApi()
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: 'Review order' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'highlighted delivery details',
  )
  for (const [name, value] of Object.entries({
    'Full name': 'Mika Santos',
    'Street address': '24 Acacia',
    Barangay: 'Central',
    'City or municipality': 'Quezon City',
    'Province or region': 'Metro Manila',
    'Postal code': '1100',
    Mobile: '09170000000',
  }))
    fireEvent.change(screen.getByLabelText(name), { target: { value } })
  fireEvent.change(screen.getByLabelText('Discount code'), {
    target: { value: 'WELCOME10' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
  await waitFor(() =>
    expect(screen.getAllByText('₱2,052').length).toBeGreaterThan(0),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Remove discount' }))
  await waitFor(() =>
    expect(
      screen.queryByRole('button', { name: 'Remove discount' }),
    ).not.toBeInTheDocument(),
  )
  fireEvent.click(screen.getByRole('button', { name: 'Review order' }))
  expect(
    screen.getByRole('heading', { name: 'Review order' }),
  ).toBeInTheDocument()
  const summary = screen.getByRole('complementary', { name: 'Order summary' })
  const collapsedSummary = within(summary).getByText(/Order summary · ₱2,280/)
  const placeOrder = within(summary).getByRole('button', {
    name: 'Place test order',
  })
  const backToDelivery = within(summary).getByRole('button', {
    name: 'Back to delivery',
  })
  expect(collapsedSummary.closest('details')).not.toHaveAttribute('open')
  expect(
    screen
      .getByRole('heading', { name: 'Payment' })
      .compareDocumentPosition(collapsedSummary) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
  expect(
    collapsedSummary.compareDocumentPosition(placeOrder) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
  expect(
    placeOrder.compareDocumentPosition(backToDelivery) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy()
  expect(
    screen.getAllByRole('button', { name: 'Place test order' }),
  ).toHaveLength(1)
  fireEvent.click(screen.getByRole('button', { name: 'Edit contact' }))
  expect(screen.getByLabelText('Street address')).toHaveValue('24 Acacia')
  expect(screen.getByLabelText('Email address')).toHaveAttribute('readonly')
})
it('keeps an unresolved submission key across reload without storing delivery data', async () => {
  window.history.replaceState({}, '', '/checkout')
  localStorage.setItem(
    'formlane.checkout.pending.v1.customer-checkout',
    'order-key-123456789012345',
  )
  mockApi()
  render(<App />)
  const section = await screen.findByRole('region', { name: 'Earlier order' })
  expect(
    within(section).getByRole('button', { name: 'Check earlier order' }),
  ).toBeInTheDocument()
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'No completed order',
  )
  expect(
    localStorage.getItem('formlane.checkout.pending.v1.customer-checkout'),
  ).toBe('order-key-123456789012345')
  expect(
    screen.queryByRole('button', { name: 'Place test order' }),
  ).not.toBeInTheDocument()
})
it('prevents duplicate clicks and stores only the key while an order is pending', async () => {
  window.history.replaceState({}, '', '/checkout')
  const calls = mockApi({ pending: true })
  render(<App />)
  await screen.findByRole('button', { name: 'Review order' })
  for (const [name, value] of Object.entries({
    'Full name': 'Mika Santos',
    'Street address': '24 Acacia',
    Barangay: 'Central',
    'City or municipality': 'Quezon City',
    'Province or region': 'Metro Manila',
    'Postal code': '1100',
    Mobile: '09170000000',
  }))
    fireEvent.change(screen.getByLabelText(name), { target: { value } })
  fireEvent.click(screen.getByRole('button', { name: 'Review order' }))
  const place = screen.getByRole('button', { name: 'Place test order' })
  fireEvent.click(place)
  fireEvent.click(place)
  await waitFor(() =>
    expect(
      calls.mock.calls.filter(([url]) => url === '/api/auth/checkout/orders'),
    ).toHaveLength(1),
  )
  const saved = localStorage.getItem(
    'formlane.checkout.pending.v1.customer-checkout',
  )!
  expect(saved).toMatch(/^[a-f0-9-]{36}$/)
  expect(saved).not.toContain('Acacia')
})
it('loads confirmation from the authenticated order endpoint after refresh', async () => {
  window.history.replaceState(
    {},
    '',
    '/checkout/confirmation/FL-AAAAAAAAAAAAAAAAAAAAAAAA',
  )
  const calls = mockApi()
  render(<App />)
  expect(
    await screen.findByRole('heading', { name: 'Order confirmed' }),
  ).toBeInTheDocument()
  expect(screen.getByText(/No real payment was taken/)).toBeInTheDocument()
  expect(
    calls.mock.calls.some(
      ([url]) => url === '/api/auth/orders/FL-AAAAAAAAAAAAAAAAAAAAAAAA',
    ),
  ).toBe(true)
})
it('retains the exact idempotency key for an explicit retry after connection loss', async () => {
  window.history.replaceState({}, '', '/checkout')
  const calls = mockApi({ failOrder: true })
  render(<App />)
  await screen.findByRole('button', { name: 'Review order' })
  for (const [name, value] of Object.entries({
    'Full name': 'Mika Santos',
    'Street address': '24 Acacia',
    Barangay: 'Central',
    'City or municipality': 'Quezon City',
    'Province or region': 'Metro Manila',
    'Postal code': '1100',
    Mobile: '09170000000',
  }))
    fireEvent.change(screen.getByLabelText(name), { target: { value } })
  fireEvent.click(screen.getByRole('button', { name: 'Review order' }))
  fireEvent.click(screen.getByRole('button', { name: 'Place test order' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Connection lost')
  fireEvent.click(screen.getByRole('button', { name: 'Retry same order' }))
  await waitFor(() =>
    expect(
      calls.mock.calls.filter(([url]) => url === '/api/auth/checkout/orders'),
    ).toHaveLength(2),
  )
  const requests = calls.mock.calls
    .filter(([url]) => url === '/api/auth/checkout/orders')
    .map(([, init]) => JSON.parse(String(init?.body)))
  expect(requests[0]).toEqual(requests[1])
})
it('requires a new review after a confirmed checkout conflict', async () => {
  window.history.replaceState({}, '', '/checkout')
  mockApi({ conflict: true })
  render(<App />)
  await screen.findByRole('button', { name: 'Review order' })
  for (const [name, value] of Object.entries({
    'Full name': 'Mika Santos',
    'Street address': '24 Acacia',
    Barangay: 'Central',
    'City or municipality': 'Quezon City',
    'Province or region': 'Metro Manila',
    'Postal code': '1100',
    Mobile: '09170000000',
  }))
    fireEvent.change(screen.getByLabelText(name), { target: { value } })
  fireEvent.click(screen.getByRole('button', { name: 'Review order' }))
  fireEvent.click(screen.getByRole('button', { name: 'Place test order' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Review your order again',
  )
  expect(
    localStorage.getItem('formlane.checkout.pending.v1.customer-checkout'),
  ).toBeNull()
  expect(
    await screen.findByRole('button', { name: 'Review order' }),
  ).toBeInTheDocument()
})
it('releases an unresolved attempt only after confirmed server abandonment', async () => {
  window.history.replaceState({}, '', '/checkout')
  localStorage.setItem(
    'formlane.checkout.pending.v1.customer-checkout',
    'order-key-123456789012345',
  )
  const calls = mockApi()
  render(<App />)
  await screen.findByRole('alert')
  fireEvent.click(
    screen.getByRole('button', { name: 'Cancel earlier attempt' }),
  )
  expect(
    await screen.findByRole('heading', { name: 'Checkout' }),
  ).toBeInTheDocument()
  expect(
    localStorage.getItem('formlane.checkout.pending.v1.customer-checkout'),
  ).toBeNull()
  const call = calls.mock.calls.find(
    ([url]) => url === '/api/auth/checkout/abandon',
  )!
  expect(JSON.parse(String(call[1]?.body))).toEqual({
    key: 'order-key-123456789012345',
  })
})
it('ignores a delayed quotation after account switching', async () => {
  window.history.replaceState({}, '', '/checkout')
  let signedIn: typeof customer | null = customer
  let finish!: () => void
  let requested = false
  const held = new Promise<void>((resolve) => {
    finish = resolve
  })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === '/api/auth/session')
        return { ok: true, json: async () => ({ customer: signedIn }) }
      if (url === '/api/auth/csrf')
        return { ok: true, json: async () => ({ csrfToken: 'csrf' }) }
      if (url === '/api/auth/shopping')
        return {
          ok: true,
          json: async () => ({ wishlist: [], cart: [], version: 0 }),
        }
      if (url === '/api/auth/checkout/preview') {
        requested = true
        await held
        return {
          ok: true,
          json: async () => ({
            version: 1,
            quoteHash: 'a'.repeat(64),
            items: [item],
            subtotal: 228000,
            shipping: 0,
            discountAmount: 0,
            total: 228000,
            discountCode: null,
            currency: 'PHP',
          }),
        }
      }
      throw new Error('Unexpected request')
    }),
  )
  render(<App />)
  await waitFor(() => expect(requested).toBe(true))
  signedIn = null
  fireEvent(
    window,
    new StorageEvent('storage', {
      key: 'formlane.auth.changed',
      newValue: 'switch',
    }),
  )
  await screen.findByRole('link', { name: 'Sign in' })
  finish()
  await waitFor(() =>
    expect(screen.queryByText('Cotton Shirt')).not.toBeInTheDocument(),
  )
})
it('ignores an older discount quotation after a newer removal completes', async () => {
  window.history.replaceState({}, '', '/checkout')
  const calls = mockApi()
  const original = calls.getMockImplementation()!
  let release!: () => void
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  calls.mockImplementation(async (url: string, init?: RequestInit) => {
    if (
      url === '/api/auth/checkout/preview' &&
      JSON.parse(String(init?.body)).discountCode === 'LATE'
    )
      await held
    return original(url, init)
  })
  render(<App />)
  await screen.findByRole('button', { name: 'Review order' })
  fireEvent.change(screen.getByLabelText('Discount code'), {
    target: { value: 'WELCOME10' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
  await screen.findByRole('button', { name: 'Remove discount' })
  fireEvent.change(screen.getByLabelText('Discount code'), {
    target: { value: 'LATE' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
  expect(screen.getByRole('button', { name: 'Review order' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: 'Remove discount' }))
  await waitFor(() =>
    expect(
      screen.queryByRole('button', { name: 'Remove discount' }),
    ).not.toBeInTheDocument(),
  )
  release()
  await waitFor(() =>
    expect(screen.getByLabelText('Discount code')).toHaveValue(''),
  )
  expect(screen.queryByText('LATE')).not.toBeInTheDocument()
})

it('rejects browser forward to review after the street address is removed', async () => {
  window.history.replaceState({}, '', '/checkout')
  const calls = mockApi()
  render(<App />)
  await screen.findByRole('button', { name: 'Review order' })
  for (const [name, value] of Object.entries({
    'Full name': 'Mika Santos',
    'Street address': '24 Acacia',
    Barangay: 'Central',
    'City or municipality': 'Quezon City',
    'Province or region': 'Metro Manila',
    'Postal code': '1100',
    Mobile: '09170000000',
  }))
    fireEvent.change(screen.getByLabelText(name), { target: { value } })
  fireEvent.click(screen.getByRole('button', { name: 'Review order' }))
  fireEvent(window, new PopStateEvent('popstate', { state: {} }))
  fireEvent.change(screen.getByLabelText('Street address'), {
    target: { value: '' },
  })
  fireEvent(
    window,
    new PopStateEvent('popstate', { state: { checkoutStep: 'review' } }),
  )
  expect(screen.getByLabelText('Street address')).toHaveAttribute(
    'aria-invalid',
    'true',
  )
  expect(screen.getByText('Enter a valid street address.')).toBeInTheDocument()
  expect(
    screen.queryByRole('button', { name: 'Place test order' }),
  ).not.toBeInTheDocument()
  expect(
    localStorage.getItem('formlane.checkout.pending.v1.customer-checkout'),
  ).toBeNull()
  expect(
    calls.mock.calls.some(([url]) => url === '/api/auth/checkout/orders'),
  ).toBe(false)
})
it('does not present a cancelled order as confirmed', async () => {
  window.history.replaceState(
    {},
    '',
    '/checkout/confirmation/FL-AAAAAAAAAAAAAAAAAAAAAAAA',
  )
  mockApi({ status: 'CANCELLED' })
  render(<App />)
  expect(
    await screen.findByRole('heading', { name: 'Order cancelled' }),
  ).toBeInTheDocument()
  expect(
    screen.queryByRole('heading', { name: 'Order confirmed' }),
  ).not.toBeInTheDocument()
  expect(screen.getByText('This order has been cancelled.')).toBeInTheDocument()
})

it('keeps a submission key when a conflict has an unrecognized code', async () => {
  window.history.replaceState({}, '', '/checkout')
  mockApi({ conflict: true, conflictCode: 'UNEXPECTED_CONFLICT' })
  render(<App />)
  await screen.findByRole('button', { name: 'Review order' })
  for (const [name, value] of Object.entries({
    'Full name': 'Mika Santos',
    'Street address': '24 Acacia',
    Barangay: 'Central',
    'City or municipality': 'Quezon City',
    'Province or region': 'Metro Manila',
    'Postal code': '1100',
    Mobile: '09170000000',
  }))
    fireEvent.change(screen.getByLabelText(name), { target: { value } })
  fireEvent.click(screen.getByRole('button', { name: 'Review order' }))
  fireEvent.click(screen.getByRole('button', { name: 'Place test order' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Check the earlier order',
  )
  expect(
    localStorage.getItem('formlane.checkout.pending.v1.customer-checkout'),
  ).toBeTruthy()
  expect(
    screen.getByRole('region', { name: 'Earlier order' }),
  ).toBeInTheDocument()
})

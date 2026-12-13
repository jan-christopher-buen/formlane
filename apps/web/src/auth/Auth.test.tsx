import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { App } from '../App'

const customer = {
  id: 'customer-one',
  firstName: 'Sam',
  email: 'sam@example.test',
}
function setup(session: typeof customer | null = null) {
  const fetchMock = vi.fn(async (url: string, options?: RequestInit) => {
    if (url === '/api/auth/session')
      return { ok: true, json: async () => ({ customer: session }) }
    if (url === '/api/auth/shopping')
      return {
        ok: true,
        json: async () => ({ wishlist: [], cart: [], version: 0 }),
      }
    if (url === '/api/auth/csrf')
      return { ok: true, json: async () => ({ csrfToken: 'test-csrf' }) }
    if (url === '/api/auth/register' || url === '/api/auth/resend-verification')
      return { ok: true, json: async () => ({ message: 'ok' }) }
    if (url === '/api/auth/login')
      return {
        ok: false,
        json: async () => ({ error: 'Invalid email or password.' }),
      }
    if (url === '/api/auth/profile' && options?.method === 'PATCH')
      return { ok: true, json: async () => ({ customer }) }
    return {
      ok: true,
      json: async () => ({
        data: [],
        pagination: { page: 1, limit: 12, total: 0, totalPages: 0 },
      }),
    }
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}
afterEach(() => {
  localStorage.clear()
  window.history.replaceState({}, '', '/')
  vi.unstubAllGlobals()
})
it('protects the account page until the session is resolved', async () => {
  window.history.replaceState({}, '', '/account')
  setup()
  render(<App />)
  expect(screen.getByRole('status')).toHaveTextContent('Checking your session')
  const link = await screen.findByRole('link', { name: 'sign in' })
  expect(link).toHaveAttribute('href', '/sign-in?returnTo=%2Faccount')
  expect(screen.queryByText(/Hello,/)).not.toBeInTheDocument()
})
it('renders the authenticated header and private account only for an authenticated session', async () => {
  window.history.replaceState({}, '', '/account')
  setup(customer)
  render(<App />)
  expect(
    await screen.findByRole('heading', { name: 'Hello, Sam.' }),
  ).toBeInTheDocument()
  expect(
    screen.getByText('Verified email: sam@example.test'),
  ).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Account' })).toHaveAttribute(
    'href',
    '/account',
  )
})
it('submits registration and supports password visibility', async () => {
  window.history.replaceState({}, '', '/create-account')
  const fetchMock = setup()
  render(<App />)
  fireEvent.change(await screen.findByLabelText('First name'), {
    target: { value: 'Sam' },
  })
  fireEvent.change(screen.getByLabelText('Email address'), {
    target: { value: 'sam@example.test' },
  })
  const password = screen.getByLabelText('Password')
  fireEvent.change(password, { target: { value: 'a long pass phrase' } })
  fireEvent.click(screen.getByRole('button', { name: 'Show password' }))
  expect(password).toHaveAttribute('type', 'text')
  fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
  expect(
    await screen.findByText(/check your email for a verification link/i),
  ).toBeInTheDocument()
  const call = fetchMock.mock.calls.find(
    ([url]) => url === '/api/auth/register',
  )!
  expect(JSON.parse(String(call[1]?.body))).toEqual({
    firstName: 'Sam',
    email: 'sam@example.test',
    password: 'a long pass phrase',
  })
  expect(call[1]?.headers).toMatchObject({ 'X-CSRF-Token': 'test-csrf' })
})
it('shows and focuses a generic sign-in error', async () => {
  window.history.replaceState({}, '', '/sign-in')
  setup()
  render(<App />)
  fireEvent.change(await screen.findByLabelText('Email address'), {
    target: { value: 'sam@example.test' },
  })
  fireEvent.change(screen.getByLabelText('Password'), {
    target: { value: 'wrong password' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Invalid email or password.',
  )
  await waitFor(() => expect(screen.getByRole('alert')).toHaveFocus())
})
it('removes reset tokens from the address while keeping the form usable', async () => {
  window.history.replaceState({}, '', '/reset-password#token=example-token')
  setup()
  render(<App />)
  expect(
    await screen.findByRole('heading', { name: 'Reset password' }),
  ).toBeInTheDocument()
  await waitFor(() => expect(window.location.hash).toBe(''))
  expect(screen.getByLabelText('Password')).toBeInTheDocument()
  expect(screen.queryByText(/missing its token/)).not.toBeInTheDocument()
})
it('preserves device items after a failed merge and retries with the same idempotency key', async () => {
  window.history.replaceState({}, '', '/review-bag')
  const guest = {
    wishlist: ['shirt'],
    cart: [{ variantId: 'one', quantity: 2 }],
  }
  localStorage.setItem(
    'formlane.wishlist.v1',
    JSON.stringify({ version: 1, data: guest.wishlist }),
  )
  localStorage.setItem(
    'formlane.cart.v1',
    JSON.stringify({ version: 1, data: guest.cart }),
  )
  const keys: string[] = []
  let calls = 0
  const quote = {
    data: [
      {
        variantId: 'one',
        quantity: 2,
        status: 'available',
        product: { name: 'Shirt', slug: 'shirt', price: 1000, image: null },
        color: 'Sand',
        size: 'M',
        lineTotal: 2000,
      },
    ],
    subtotal: 2000,
    currency: 'PHP',
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, options?: RequestInit) => {
      if (url === '/api/auth/session')
        return { ok: true, json: async () => ({ customer }) }
      if (url === '/api/auth/shopping')
        return {
          ok: true,
          json: async () => ({ wishlist: [], cart: [], version: 0 }),
        }
      if (url === '/api/auth/csrf')
        return { ok: true, json: async () => ({ csrfToken: 'test-csrf' }) }
      if (url === '/api/cart/validate')
        return { ok: true, json: async () => quote }
      if (url === '/api/auth/shopping/preview')
        return {
          ok: true,
          json: async () => ({
            version: 0,
            account: { wishlist: [], cart: [] },
            guest,
            combined: { ...guest, conflicts: [] },
            quote,
          }),
        }
      if (url === '/api/auth/shopping/combine') {
        keys.push(JSON.parse(String(options?.body)).key)
        calls++
        return calls === 1
          ? { ok: false, json: async () => ({ error: 'Temporary failure' }) }
          : { ok: true, json: async () => ({ message: 'ok' }) }
      }
      throw new Error(`Unexpected request ${url}`)
    }),
  )
  render(<App />)
  const combine = await screen.findByRole('button', { name: 'Combine bags' })
  fireEvent.click(combine)
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Temporary failure',
  )
  expect(localStorage.getItem('formlane.cart.v1')).not.toBeNull()
  fireEvent.click(combine)
  expect(
    await screen.findByRole('heading', { name: 'Resolve device items' }),
  ).toBeInTheDocument()
  for (const select of screen.getAllByRole('combobox'))
    fireEvent.change(select, { target: { value: 'subtract' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save device choices' }))
  expect(keys).toHaveLength(2)
  expect(keys[0]).toBe(keys[1])
  expect(JSON.parse(localStorage.getItem('formlane.cart.v1')!).data).toEqual([])
  expect(
    JSON.parse(localStorage.getItem('formlane.wishlist.v1')!).data,
  ).toEqual([])
})
it('clears private account content when another tab ends the session', async () => {
  window.history.replaceState({}, '', '/account')
  let signedIn = true
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === '/api/auth/session')
        return {
          ok: true,
          json: async () => ({ customer: signedIn ? customer : null }),
        }
      if (url === '/api/auth/shopping')
        return {
          ok: true,
          json: async () => ({ wishlist: ['shirt'], cart: [], version: 1 }),
        }
      return {
        ok: true,
        json: async () => ({
          data: [],
          pagination: { page: 1, limit: 12, total: 0, totalPages: 0 },
        }),
      }
    }),
  )
  render(<App />)
  expect(
    await screen.findByRole('heading', { name: 'Hello, Sam.' }),
  ).toBeInTheDocument()
  signedIn = false
  fireEvent(
    window,
    new StorageEvent('storage', {
      key: 'formlane.auth.changed',
      newValue: 'new-session',
    }),
  )
  expect(
    await screen.findByRole('link', { name: 'sign in' }),
  ).toBeInTheDocument()
  expect(
    screen.queryByText('Verified email: sam@example.test'),
  ).not.toBeInTheDocument()
  expect(localStorage.getItem('formlane.wishlist.v1')).toBeNull()
})
it('lets a different customer combine device items without overwriting a prior account attempt', async () => {
  window.history.replaceState({}, '', '/review-bag')
  const old = JSON.stringify({
    customerId: 'previous-customer',
    snapshot: JSON.stringify({ wishlist: ['old-item'], cart: [] }),
    key: 'previous-idempotency-key-12345',
  })
  localStorage.setItem('formlane.shopping-import.v1', old)
  const guest = { wishlist: ['shirt'], cart: [] }
  localStorage.setItem(
    'formlane.wishlist.v1',
    JSON.stringify({ version: 1, data: guest.wishlist }),
  )
  let received: unknown
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, options?: RequestInit) => {
      if (url === '/api/auth/session')
        return { ok: true, json: async () => ({ customer }) }
      if (url === '/api/auth/shopping')
        return {
          ok: true,
          json: async () => ({ wishlist: [], cart: [], version: 0 }),
        }
      if (url === '/api/auth/csrf')
        return { ok: true, json: async () => ({ csrfToken: 'test-csrf' }) }
      if (url === '/api/auth/shopping/preview')
        return {
          ok: true,
          json: async () => ({
            version: 0,
            account: { wishlist: [], cart: [] },
            guest,
            combined: { ...guest, conflicts: [] },
            quote: { data: [], subtotal: 0 },
          }),
        }
      if (url === '/api/auth/shopping/combine') {
        received = JSON.parse(String(options?.body))
        return { ok: true, json: async () => ({ message: 'ok' }) }
      }
      throw new Error('Unexpected request')
    }),
  )
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: 'Combine bags' }))
  expect(
    await screen.findByText(/device items were combined/i),
  ).toBeInTheDocument()
  expect(received).toMatchObject({ guest })
  expect(localStorage.getItem('formlane.shopping-import.v1')).toBe(old)
  expect(localStorage.getItem('formlane.wishlist.v1')).toBeNull()
})
it('reviews and retries an earlier attempt without deleting newer device items', async () => {
  window.history.replaceState({}, '', '/review-bag')
  const original = { wishlist: ['shirt'], cart: [] }
  const newer = { wishlist: ['bag'], cart: [] }
  localStorage.setItem(
    'formlane.shopping-import.v1',
    JSON.stringify({
      customerId: customer.id,
      snapshot: JSON.stringify(original),
      key: 'prior-idempotency-key-123456',
    }),
  )
  localStorage.setItem(
    'formlane.wishlist.v1',
    JSON.stringify({ version: 1, data: newer.wishlist }),
  )
  let sent: { key: string; guest: typeof original } | undefined
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, options?: RequestInit) => {
      if (url === '/api/auth/session')
        return { ok: true, json: async () => ({ customer }) }
      if (url === '/api/auth/shopping')
        return {
          ok: true,
          json: async () => ({ wishlist: [], cart: [], version: 2 }),
        }
      if (url === '/api/auth/csrf')
        return { ok: true, json: async () => ({ csrfToken: 'test-csrf' }) }
      if (url === '/api/auth/shopping/import-status')
        return { ok: true, json: async () => ({ status: 'missing' }) }
      if (url === '/api/auth/shopping/preview') {
        const guest = JSON.parse(String(options?.body))
        return {
          ok: true,
          json: async () => ({
            version: 2,
            account: { wishlist: [], cart: [] },
            guest,
            combined: { ...guest, conflicts: [] },
            quote: { data: [], subtotal: 0 },
          }),
        }
      }
      if (url === '/api/auth/shopping/combine') {
        sent = JSON.parse(String(options?.body))
        return { ok: true, json: async () => ({ message: 'ok' }) }
      }
      throw new Error('Unexpected request')
    }),
  )
  render(<App />)
  fireEvent.click(
    await screen.findByRole('button', {
      name: 'Review earlier import attempt',
    }),
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Combine bags' }))
  expect(
    await screen.findByRole('heading', { name: 'Resolve device items' }),
  ).toBeInTheDocument()
  expect(localStorage.getItem('formlane.wishlist.v1')).toContain('bag')
  fireEvent.click(screen.getByRole('button', { name: 'Save device choices' }))
  expect(sent).toMatchObject({
    key: 'prior-idempotency-key-123456',
    guest: original,
  })
  expect(localStorage.getItem('formlane.wishlist.v1')).toContain('bag')
  expect(localStorage.getItem('formlane.shopping-import.v1')).toBeNull()
})
it('does not clear device items when an import completes after account switching', async () => {
  window.history.replaceState({}, '', '/review-bag')
  const guest = { wishlist: ['shirt'], cart: [] }
  localStorage.setItem(
    'formlane.wishlist.v1',
    JSON.stringify({ version: 1, data: guest.wishlist }),
  )
  let activeCustomer: typeof customer | null = customer
  let finish!: () => void
  const held = new Promise<void>((resolve) => {
    finish = resolve
  })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === '/api/auth/session')
        return { ok: true, json: async () => ({ customer: activeCustomer }) }
      if (url === '/api/auth/shopping')
        return {
          ok: true,
          json: async () => ({ wishlist: [], cart: [], version: 0 }),
        }
      if (url === '/api/auth/csrf')
        return { ok: true, json: async () => ({ csrfToken: 'test-csrf' }) }
      if (url === '/api/auth/shopping/preview')
        return {
          ok: true,
          json: async () => ({
            version: 0,
            account: { wishlist: [], cart: [] },
            guest,
            combined: { ...guest, conflicts: [] },
            quote: { data: [], subtotal: 0 },
          }),
        }
      if (url === '/api/auth/shopping/combine') {
        await held
        return { ok: true, json: async () => ({ message: 'ok' }) }
      }
      throw new Error('Unexpected request')
    }),
  )
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: 'Combine bags' }))
  await screen.findByRole('button', { name: 'Combining…' })
  activeCustomer = null
  fireEvent(
    window,
    new StorageEvent('storage', {
      key: 'formlane.auth.changed',
      newValue: 'switch',
    }),
  )
  await screen.findByRole('link', { name: 'sign in' })
  finish()
  await waitFor(() =>
    expect(
      localStorage.getItem('formlane.shopping-import.v2.customer-one'),
    ).not.toBeNull(),
  )
  expect(localStorage.getItem('formlane.wishlist.v1')).toContain('shirt')
})
it('refreshes a stale preview and keeps the same retry key before reconfirming', async () => {
  window.history.replaceState({}, '', '/review-bag')
  const guest = { wishlist: ['shirt'], cart: [] }
  localStorage.setItem(
    'formlane.wishlist.v1',
    JSON.stringify({ version: 1, data: guest.wishlist }),
  )
  const keys: string[] = []
  let previewVersion = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, options?: RequestInit) => {
      if (url === '/api/auth/session')
        return { ok: true, json: async () => ({ customer }) }
      if (url === '/api/auth/shopping')
        return {
          ok: true,
          json: async () => ({ wishlist: [], cart: [], version: 0 }),
        }
      if (url === '/api/auth/csrf')
        return { ok: true, json: async () => ({ csrfToken: 'test-csrf' }) }
      if (url === '/api/auth/shopping/import-status')
        return { ok: true, json: async () => ({ status: 'missing' }) }
      if (url === '/api/auth/shopping/preview')
        return {
          ok: true,
          json: async () => ({
            version: previewVersion++,
            account: { wishlist: [], cart: [] },
            guest,
            combined: { ...guest, conflicts: [] },
            quote: { data: [], subtotal: 0 },
          }),
        }
      if (url === '/api/auth/shopping/combine') {
        const body = JSON.parse(String(options?.body))
        keys.push(body.key)
        return body.version === 0
          ? {
              ok: false,
              json: async () => ({
                error: 'Your account bag changed. Review it again.',
              }),
            }
          : { ok: true, json: async () => ({ message: 'ok' }) }
      }
      throw new Error('Unexpected request')
    }),
  )
  render(<App />)
  fireEvent.click(await screen.findByRole('button', { name: 'Combine bags' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Review it again')
  expect(localStorage.getItem('formlane.wishlist.v1')).not.toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Refresh review' }))
  await waitFor(() =>
    expect(screen.queryByRole('alert')).not.toBeInTheDocument(),
  )
  await waitFor(() => expect(previewVersion).toBe(2))
  fireEvent.click(screen.getByRole('button', { name: 'Combine bags' }))
  expect(
    await screen.findByRole('heading', { name: 'Resolve device items' }),
  ).toBeInTheDocument()
  fireEvent.change(screen.getByRole('combobox'), {
    target: { value: 'subtract' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Save device choices' }))
  expect(
    JSON.parse(localStorage.getItem('formlane.wishlist.v1')!).data,
  ).toEqual([])
  expect(keys).toHaveLength(2)
  expect(keys[0]).toBe(keys[1])
})
it('revalidates an expired session on a shopping 401 without clearing guest data', async () => {
  window.history.replaceState({}, '', '/account')
  localStorage.setItem(
    'formlane.wishlist.v1',
    JSON.stringify({ version: 1, data: ['shirt'] }),
  )
  let checks = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === '/api/auth/session')
        return {
          ok: true,
          json: async () => ({ customer: checks++ === 0 ? customer : null }),
        }
      if (url === '/api/auth/shopping')
        return {
          ok: false,
          status: 401,
          json: async () => ({ error: 'Please sign in.' }),
        }
      throw new Error('Unexpected request')
    }),
  )
  render(<App />)
  expect(
    await screen.findByRole('link', { name: 'sign in' }),
  ).toBeInTheDocument()
  expect(screen.queryByText(/Hello, Sam/)).not.toBeInTheDocument()
  expect(localStorage.getItem('formlane.wishlist.v1')).toContain('shirt')
  expect(checks).toBe(2)
})
it('shows account shopping load failure and retries rather than showing an empty wishlist', async () => {
  window.history.replaceState({}, '', '/wishlist')
  let attempts = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === '/api/auth/session')
        return { ok: true, json: async () => ({ customer }) }
      if (url === '/api/auth/shopping') {
        attempts++
        if (attempts === 1) throw new Error('offline')
        return {
          ok: true,
          json: async () => ({ wishlist: [], cart: [], version: 0 }),
        }
      }
      throw new Error('Unexpected request')
    }),
  )
  render(<App />)
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Account shopping data is unavailable',
  )
  expect(screen.queryByText(/Your wishlist is empty/)).not.toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText(/Your wishlist is empty/)).toBeInTheDocument()
})

it('recovers a committed import before capacity preview and preserves newer variant edits', async () => {
  window.history.replaceState({}, '', '/review-bag')
  const imported = {
    wishlist: [],
    cart: [
      { variantId: 'v1', quantity: 12 },
      { variantId: 'v2', quantity: 1 },
    ],
  }
  const current = [
    { variantId: 'v1', quantity: 14 },
    { variantId: 'v2', quantity: 1 },
    { variantId: 'v3', quantity: 3 },
  ]
  localStorage.setItem(
    'formlane.shopping-import.v2.customer-one',
    JSON.stringify({
      customerId: customer.id,
      snapshot: JSON.stringify(imported),
      key: 'prior-idempotency-key-123456',
    }),
  )
  localStorage.setItem(
    'formlane.cart.v1',
    JSON.stringify({ version: 1, data: current }),
  )
  const fetchMock = vi.fn(async (url: string, options?: RequestInit) => {
    if (url === '/api/auth/session')
      return { ok: true, json: async () => ({ customer }) }
    if (url === '/api/auth/csrf')
      return { ok: true, json: async () => ({ csrfToken: 'test-csrf' }) }
    if (url === '/api/auth/shopping')
      return {
        ok: true,
        json: async () => ({ wishlist: [], cart: imported.cart, version: 1 }),
      }
    if (url === '/api/auth/shopping/import-status')
      return { ok: true, json: async () => ({ status: 'completed' }) }
    if (url === '/api/cart/validate') {
      const lines = JSON.parse(String(options?.body)).lines as typeof current
      return {
        ok: true,
        json: async () => ({
          data: lines.map((x) => ({
            ...x,
            status: 'available',
            product: {
              name: 'Cotton Shirt',
              slug: 'shirt',
              price: 100,
              image: null,
            },
            color: x.variantId === 'v1' ? 'Sand' : 'Ink',
            size: x.variantId === 'v1' ? 'M' : 'L',
          })),
          subtotal: 0,
        }),
      }
    }
    throw new Error(`Unexpected request ${url}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  render(<App />)
  const sand = await screen.findByLabelText(/Cotton Shirt — Sand \/ M/)
  const ink = await screen.findByLabelText(/Cotton Shirt — Ink \/ L/)
  fireEvent.change(sand, { target: { value: 'subtract' } })
  fireEvent.change(ink, { target: { value: 'subtract' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save device choices' }))
  expect(JSON.parse(localStorage.getItem('formlane.cart.v1')!).data).toEqual([
    { variantId: 'v1', quantity: 2 },
    { variantId: 'v3', quantity: 3 },
  ])
  expect(
    fetchMock.mock.calls.some(
      ([url]) =>
        url === '/api/auth/shopping/preview' ||
        url === '/api/auth/shopping/combine',
    ),
  ).toBe(false)
})

it('does not bypass capacity conflicts for an uncommitted attempt', async () => {
  window.history.replaceState({}, '', '/review-bag')
  const guest = { wishlist: [], cart: [{ variantId: 'v1', quantity: 12 }] }
  localStorage.setItem(
    'formlane.shopping-import.v2.customer-one',
    JSON.stringify({
      customerId: customer.id,
      snapshot: JSON.stringify(guest),
      key: 'prior-idempotency-key-123456',
    }),
  )
  localStorage.setItem(
    'formlane.cart.v1',
    JSON.stringify({ version: 1, data: guest.cart }),
  )
  const fetchMock = vi.fn(async (url: string) => {
    if (url === '/api/auth/session')
      return { ok: true, json: async () => ({ customer }) }
    if (url === '/api/auth/csrf')
      return { ok: true, json: async () => ({ csrfToken: 'test-csrf' }) }
    if (url === '/api/auth/shopping')
      return { ok: true, json: async () => ({ ...guest, version: 1 }) }
    if (url === '/api/auth/shopping/import-status')
      return { ok: true, json: async () => ({ status: 'missing' }) }
    if (url === '/api/auth/shopping/preview')
      return {
        ok: true,
        json: async () => ({
          version: 1,
          account: guest,
          guest,
          combined: {
            wishlist: [],
            cart: [{ variantId: 'v1', quantity: 24 }],
            conflicts: ['A combined variant exceeds 20 units.'],
          },
          quote: null,
        }),
      }
    if (url === '/api/cart/validate')
      return { ok: true, json: async () => ({ data: [], subtotal: 0 }) }
    throw new Error(`Unexpected request ${url}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  render(<App />)
  expect(
    await screen.findByText('A combined variant exceeds 20 units.'),
  ).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Combine bags' })).toBeDisabled()
  expect(
    screen.getByRole('button', { name: 'Check earlier import again' }),
  ).toBeInTheDocument()
  expect(
    fetchMock.mock.calls.some(([url]) => url === '/api/auth/shopping/combine'),
  ).toBe(false)
})

it.each(['conflict', 'missing'] as const)(
  'preserves device items when a locally completed attempt has server status %s',
  async (status) => {
    window.history.replaceState({}, '', '/review-bag')
    const guest = { wishlist: ['shirt'], cart: [] }
    localStorage.setItem(
      'formlane.shopping-import.v2.customer-one',
      JSON.stringify({
        customerId: customer.id,
        snapshot: JSON.stringify(guest),
        key: 'prior-idempotency-key-123456',
        completed: true,
      }),
    )
    localStorage.setItem(
      'formlane.wishlist.v1',
      JSON.stringify({ version: 1, data: guest.wishlist }),
    )
    const fetchMock = vi.fn(async (url: string) => {
      if (url === '/api/auth/session')
        return { ok: true, json: async () => ({ customer }) }
      if (url === '/api/auth/csrf')
        return { ok: true, json: async () => ({ csrfToken: 'test-csrf' }) }
      if (url === '/api/auth/shopping')
        return {
          ok: true,
          json: async () => ({ wishlist: [], cart: [], version: 0 }),
        }
      if (url === '/api/auth/shopping/import-status')
        return { ok: true, json: async () => ({ status }) }
      throw new Error(`Unexpected request ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'could not be verified',
    )
    expect(localStorage.getItem('formlane.wishlist.v1')).toContain('shirt')
    expect(
      screen.queryByRole('button', { name: 'Combine bags' }),
    ).not.toBeInTheDocument()
  },
)

it('ignores a recovery response after the customer switches accounts', async () => {
  window.history.replaceState({}, '', '/review-bag')
  const guest = { wishlist: ['shirt'], cart: [] }
  localStorage.setItem(
    'formlane.shopping-import.v2.customer-one',
    JSON.stringify({
      customerId: customer.id,
      snapshot: JSON.stringify(guest),
      key: 'prior-idempotency-key-123456',
    }),
  )
  localStorage.setItem(
    'formlane.wishlist.v1',
    JSON.stringify({ version: 1, data: guest.wishlist }),
  )
  let activeCustomer: typeof customer | null = customer
  let finish!: () => void
  const held = new Promise<void>((resolve) => {
    finish = resolve
  })
  let requested = false
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      if (url === '/api/auth/session')
        return { ok: true, json: async () => ({ customer: activeCustomer }) }
      if (url === '/api/auth/csrf')
        return { ok: true, json: async () => ({ csrfToken: 'test-csrf' }) }
      if (url === '/api/auth/shopping')
        return {
          ok: true,
          json: async () => ({ wishlist: [], cart: [], version: 0 }),
        }
      if (url === '/api/auth/shopping/import-status') {
        requested = true
        await held
        return { ok: true, json: async () => ({ status: 'completed' }) }
      }
      throw new Error(`Unexpected request ${url}`)
    }),
  )
  render(<App />)
  await waitFor(() => expect(requested).toBe(true))
  activeCustomer = null
  fireEvent(
    window,
    new StorageEvent('storage', {
      key: 'formlane.auth.changed',
      newValue: 'switch',
    }),
  )
  await screen.findByRole('link', { name: 'sign in' })
  finish()
  await waitFor(() =>
    expect(localStorage.getItem('formlane.wishlist.v1')).toContain('shirt'),
  )
  expect(
    screen.queryByRole('heading', { name: 'Resolve device items' }),
  ).not.toBeInTheDocument()
  expect(
    localStorage.getItem('formlane.shopping-import.v2.customer-one'),
  ).not.toBeNull()
})

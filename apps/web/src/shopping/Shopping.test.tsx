import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ShoppingProvider, useShopping } from './ShoppingProvider'
import { CART_KEY, WISHLIST_KEY } from './state'
function Harness() {
  const s = useShopping()
  return (
    <>
      <span data-testid="wishlist">{s.wishlist.join(',')}</span>
      <span data-testid="cart">
        {s.cart.map((x) => `${x.variantId}:${x.quantity}`).join(',')}
      </span>
      <span data-testid="status">{s.status}</span>
      <span data-testid="subtotal">{s.quote?.subtotal}</span>
      <button onClick={() => s.toggle('shirt')}>toggle</button>
      <button onClick={() => s.add('variant').catch(() => {})}>add</button>
      <button onClick={() => s.remove('variant')}>remove</button>
      <button onClick={() => s.setQuantity('variant', 2)}>increase</button>
      <button onClick={s.retry}>retry</button>
    </>
  )
}
const result = (quantity: number, subtotal = 149000 * quantity) => ({
  data: [
    {
      variantId: 'variant',
      quantity,
      status: 'available',
      lineTotal: subtotal,
      product: { name: 'Shirt', slug: 'shirt', price: 149000, image: null },
      color: 'Sand',
      size: 'S',
    },
  ],
  subtotal,
  currency: 'PHP',
})
afterEach(() => localStorage.clear())
it('persists wishlist separately from cart and restores it on remount', async () => {
  const { unmount } = render(
    <ShoppingProvider>
      <Harness />
    </ShoppingProvider>,
  )
  fireEvent.click(screen.getByText('toggle'))
  await waitFor(() =>
    expect(localStorage.getItem(WISHLIST_KEY)).toContain('shirt'),
  )
  unmount()
  render(
    <ShoppingProvider>
      <Harness />
    </ShoppingProvider>,
  )
  expect(screen.getByTestId('wishlist')).toHaveTextContent('shirt')
  expect(screen.getByTestId('cart')).toBeEmptyDOMElement()
})
it('validates an addition and never removes wishlist when removing cart', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({ ok: true, json: async () => result(1) }),
  )
  render(
    <ShoppingProvider>
      <Harness />
    </ShoppingProvider>,
  )
  fireEvent.click(screen.getByText('toggle'))
  fireEvent.click(screen.getByText('add'))
  await waitFor(() =>
    expect(screen.getByTestId('cart')).toHaveTextContent('variant:1'),
  )
  fireEvent.click(screen.getByText('remove'))
  expect(screen.getByTestId('wishlist')).toHaveTextContent('shirt')
  expect(screen.getByTestId('cart')).toBeEmptyDOMElement()
})
it('applies cross-tab storage changes', async () => {
  render(
    <ShoppingProvider>
      <Harness />
    </ShoppingProvider>,
  )
  const value = JSON.stringify({
    version: 1,
    data: [{ variantId: 'variant', quantity: 2 }],
  })
  localStorage.setItem(CART_KEY, value)
  fireEvent(
    window,
    new StorageEvent('storage', {
      key: CART_KEY,
      newValue: value,
      storageArea: localStorage,
    }),
  )
  await waitFor(() =>
    expect(screen.getByTestId('cart')).toHaveTextContent('variant:2'),
  )
})
it('ignores an old quote after rapid cart changes', async () => {
  let resolveOld: (x: unknown) => void = () => {}
  const fetchMock = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveOld = resolve
        }),
    )
    .mockResolvedValue({ ok: true, json: async () => result(2, 300000) })
  localStorage.setItem(
    CART_KEY,
    JSON.stringify({
      version: 1,
      data: [{ variantId: 'variant', quantity: 1 }],
    }),
  )
  vi.stubGlobal('fetch', fetchMock)
  render(
    <ShoppingProvider>
      <Harness />
    </ShoppingProvider>,
  )
  fireEvent.click(screen.getByText('increase'))
  await waitFor(() =>
    expect(screen.getByTestId('subtotal')).toHaveTextContent('300000'),
  )
  resolveOld({ ok: true, json: async () => result(1) })
  await waitFor(() =>
    expect(screen.getByTestId('subtotal')).toHaveTextContent('300000'),
  )
})

it('does not overwrite an unsupported stored version during initialization', () => {
  const unknown = JSON.stringify({ version: 9, data: ['future'] })
  localStorage.setItem(WISHLIST_KEY, unknown)
  render(
    <ShoppingProvider>
      <Harness />
    </ShoppingProvider>,
  )
  expect(localStorage.getItem(WISHLIST_KEY)).toBe(unknown)
})

it('allows retry after a quote request fails', async () => {
  localStorage.setItem(
    CART_KEY,
    JSON.stringify({
      version: 1,
      data: [{ variantId: 'variant', quantity: 1 }],
    }),
  )
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ ok: true, json: async () => result(1) }),
  )
  render(
    <ShoppingProvider>
      <Harness />
    </ShoppingProvider>,
  )
  await waitFor(() =>
    expect(screen.getByTestId('status')).toHaveTextContent('error'),
  )
  fireEvent.click(screen.getByText('retry'))
  await waitFor(() =>
    expect(screen.getByTestId('subtotal')).toHaveTextContent('149000'),
  )
})

it('opens and dismisses the bag while restoring focus', async () => {
  const { App } = await import('../App')
  const originalShow = HTMLDialogElement.prototype.showModal
  const originalClose = HTMLDialogElement.prototype.close
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open')
  }
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [],
        pagination: { page: 1, limit: 4, total: 0, totalPages: 0 },
      }),
    }),
  )
  const catalogFetch = vi.mocked(fetch)
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, options?: RequestInit) =>
      url === '/api/auth/session'
        ? Promise.resolve({ ok: true, json: async () => ({ customer: null }) })
        : catalogFetch(url, options),
    ),
  )
  try {
    render(<App />)
    const button = await screen.findByRole('button', {
      name: 'Shopping bag (0)',
    })
    button.focus()
    fireEvent.click(button)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Close shopping bag' }))
    await waitFor(() => expect(button).toHaveFocus())
  } finally {
    HTMLDialogElement.prototype.showModal = originalShow
    HTMLDialogElement.prototype.close = originalClose
  }
})

it('uses the latest server price when a quote is refreshed', async () => {
  localStorage.setItem(
    CART_KEY,
    JSON.stringify({
      version: 1,
      data: [{ variantId: 'variant', quantity: 1 }],
    }),
  )
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => result(1) })
      .mockResolvedValue({ ok: true, json: async () => result(1, 175000) }),
  )
  render(
    <ShoppingProvider>
      <Harness />
    </ShoppingProvider>,
  )
  await waitFor(() =>
    expect(screen.getByTestId('subtotal')).toHaveTextContent('149000'),
  )
  fireEvent.click(screen.getByText('retry'))
  await waitFor(() =>
    expect(screen.getByTestId('subtotal')).toHaveTextContent('175000'),
  )
})

it('ignores stale storage event payloads and never writes an external snapshot back', async () => {
  const old = JSON.stringify({ version: 1, data: ['shirt'] })
  const newest = JSON.stringify({ version: 1, data: ['belt'] })
  localStorage.setItem(WISHLIST_KEY, old)
  render(
    <ShoppingProvider>
      <Harness />
    </ShoppingProvider>,
  )
  localStorage.setItem(WISHLIST_KEY, newest)
  const spy = vi.spyOn(Storage.prototype, 'setItem')
  fireEvent(
    window,
    new StorageEvent('storage', {
      key: WISHLIST_KEY,
      newValue: old,
      storageArea: localStorage,
    }),
  )
  await waitFor(() =>
    expect(screen.getByTestId('wishlist')).toHaveTextContent('belt'),
  )
  expect(localStorage.getItem(WISHLIST_KEY)).toBe(newest)
  expect(spy).not.toHaveBeenCalled()
})

it('applies a local action to the latest persisted data before a delayed event arrives', async () => {
  render(
    <ShoppingProvider>
      <Harness />
    </ShoppingProvider>,
  )
  localStorage.setItem(
    WISHLIST_KEY,
    JSON.stringify({ version: 1, data: ['belt'] }),
  )
  fireEvent.click(screen.getByText('toggle'))
  expect(screen.getByTestId('wishlist')).toHaveTextContent('belt,shirt')
  fireEvent(
    window,
    new StorageEvent('storage', {
      key: WISHLIST_KEY,
      newValue: JSON.stringify({ version: 1, data: ['belt'] }),
      storageArea: localStorage,
    }),
  )
  expect(screen.getByTestId('wishlist')).toHaveTextContent('belt,shirt')
})

it('reconciles removal and restored pages without resurrecting items', async () => {
  localStorage.setItem(
    WISHLIST_KEY,
    JSON.stringify({ version: 1, data: ['shirt'] }),
  )
  render(
    <ShoppingProvider>
      <Harness />
    </ShoppingProvider>,
  )
  localStorage.removeItem(WISHLIST_KEY)
  fireEvent(window, new PageTransitionEvent('pageshow', { persisted: true }))
  await waitFor(() =>
    expect(screen.getByTestId('wishlist')).toBeEmptyDOMElement(),
  )
  fireEvent(
    window,
    new StorageEvent('storage', {
      key: WISHLIST_KEY,
      newValue: JSON.stringify({ version: 1, data: ['shirt'] }),
      storageArea: localStorage,
    }),
  )
  expect(screen.getByTestId('wishlist')).toBeEmptyDOMElement()
  expect(localStorage.getItem(WISHLIST_KEY)).toBeNull()
})

it('announces when the wishlist capacity is reached', () => {
  localStorage.setItem(
    WISHLIST_KEY,
    JSON.stringify({
      version: 1,
      data: Array.from({ length: 100 }, (_, i) => `item-${i}`),
    }),
  )
  render(
    <ShoppingProvider>
      <Harness />
    </ShoppingProvider>,
  )
  fireEvent.click(screen.getByText('toggle'))
  expect(screen.getByRole('status')).toHaveTextContent('wishlist is full')
})

it('keeps the quantity control focused while a new quote is pending', async () => {
  const { CartPage } = await import('./CartViews')
  let resolveNext: (x: unknown) => void = () => {}
  localStorage.setItem(
    CART_KEY,
    JSON.stringify({
      version: 1,
      data: [{ variantId: 'variant', quantity: 1 }],
    }),
  )
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => result(1) })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveNext = resolve
          }),
      ),
  )
  render(
    <ShoppingProvider>
      <CartPage />
    </ShoppingProvider>,
  )
  const increase = await screen.findByRole('button', {
    name: /Increase quantity for Shirt/,
  })
  increase.focus()
  fireEvent.click(increase)
  expect(increase).toHaveFocus()
  expect(screen.getByRole('status')).toHaveTextContent('Checking')
  expect(screen.getByText('2')).toBeInTheDocument()
  expect(screen.queryByText('₱1,490')).not.toBeInTheDocument()
  resolveNext({ ok: true, json: async () => result(2) })
  await waitFor(() => expect(screen.getAllByText('₱2,980')).toHaveLength(2))
  expect(increase).toHaveFocus()
  fireEvent.click(screen.getByRole('button', { name: /Remove Shirt/ }))
  expect(screen.getByText(/Your shopping bag is empty/)).toBeInTheDocument()
  expect(document.activeElement).not.toBe(document.body)
})

it('names wishlist image links and serves responsive local thumbnails', async () => {
  const { WishlistPage } = await import('./WishlistPage')
  localStorage.setItem(
    WISHLIST_KEY,
    JSON.stringify({ version: 1, data: ['cotton-shirt'] }),
  )
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [
          {
            name: 'Cotton Shirt',
            slug: 'cotton-shirt',
            price: 149000,
            available: true,
            image: {
              path: '/images/products/cotton-shirt/main.webp',
              alt: 'Shirt',
            },
          },
        ],
      }),
    }),
  )
  render(
    <ShoppingProvider>
      <WishlistPage />
    </ShoppingProvider>,
  )
  const link = await screen.findByRole('link', { name: 'View Cotton Shirt' })
  const image = link.querySelector('img')!
  expect(image).toHaveAttribute(
    'srcset',
    expect.stringContaining('main-400.webp 400w'),
  )
  fireEvent.error(image)
  expect(link).toHaveTextContent('Image unavailable')
})

it('shows zero-stock lines excluded and allows removal without suggesting a reduction', async () => {
  const { CartPage } = await import('./CartViews')
  localStorage.setItem(
    CART_KEY,
    JSON.stringify({
      version: 1,
      data: [{ variantId: 'variant', quantity: 1 }],
    }),
  )
  const unavailable = {
    ...result(1, 0),
    data: [{ ...result(1).data[0], status: 'insufficient', lineTotal: 149000 }],
  }
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({ ok: true, json: async () => unavailable }),
  )
  render(
    <ShoppingProvider>
      <CartPage />
    </ShoppingProvider>,
  )
  expect(
    await screen.findByText(/excluded from the subtotal/),
  ).toHaveTextContent('Remove it or try again later')
  expect(
    screen.getByRole('button', { name: /Increase quantity/ }),
  ).toBeDisabled()
  expect(
    screen.getByRole('button', { name: /Decrease quantity/ }),
  ).toBeDisabled()
  expect(screen.getByText('₱0')).toBeInTheDocument()
})

it('does not restore a removed line when an add validation finishes late', async () => {
  let finish: (value: unknown) => void = () => {}
  localStorage.setItem(
    CART_KEY,
    JSON.stringify({
      version: 1,
      data: [{ variantId: 'variant', quantity: 1 }],
    }),
  )
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce({ ok: true, json: async () => result(1) })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve
          }),
      ),
  )
  render(
    <ShoppingProvider>
      <Harness />
    </ShoppingProvider>,
  )
  await waitFor(() =>
    expect(screen.getByTestId('subtotal')).toHaveTextContent('149000'),
  )
  fireEvent.click(screen.getByText('add'))
  fireEvent.click(screen.getByText('remove'))
  finish({ ok: true, json: async () => result(2) })
  await waitFor(() => expect(screen.getByTestId('cart')).toBeEmptyDOMElement())
  expect(JSON.parse(localStorage.getItem(CART_KEY)!).data).toEqual([])
})

it('moves focus to remove when a decrease disables the last quantity control', async () => {
  const { CartPage } = await import('./CartViews')
  localStorage.setItem(
    CART_KEY,
    JSON.stringify({
      version: 1,
      data: [{ variantId: 'variant', quantity: 2 }],
    }),
  )
  const quote = {
    ...result(2, 0),
    data: [{ ...result(2).data[0], status: 'insufficient' }],
  }
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({ ok: true, json: async () => quote }),
  )
  render(
    <ShoppingProvider>
      <CartPage />
    </ShoppingProvider>,
  )
  const decrease = await screen.findByRole('button', {
    name: /Decrease quantity for Shirt/,
  })
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: /Increase quantity for Shirt/ }),
    ).toBeDisabled(),
  )
  decrease.focus()
  fireEvent.click(decrease)
  expect(screen.getByRole('button', { name: /Remove Shirt/ })).toHaveFocus()
})

it('moves focus safely when another tab removes the focused row', async () => {
  const { CartPage } = await import('./CartViews')
  localStorage.setItem(
    CART_KEY,
    JSON.stringify({
      version: 1,
      data: [{ variantId: 'variant', quantity: 1 }],
    }),
  )
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({ ok: true, json: async () => result(1) }),
  )
  render(
    <ShoppingProvider>
      <CartPage />
    </ShoppingProvider>,
  )
  const button = await screen.findByRole('button', {
    name: /Increase quantity for Shirt/,
  })
  button.focus()
  localStorage.removeItem(CART_KEY)
  fireEvent(
    window,
    new StorageEvent('storage', {
      key: CART_KEY,
      newValue: null,
      storageArea: localStorage,
    }),
  )
  await waitFor(() =>
    expect(screen.getByText(/Your shopping bag is empty/)).toBeInTheDocument(),
  )
  expect(document.activeElement).not.toBe(document.body)
})

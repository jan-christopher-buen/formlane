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
  try {
    render(<App />)
    const button = screen.getByRole('button', { name: 'Shopping bag (0)' })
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

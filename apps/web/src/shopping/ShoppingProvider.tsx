import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { z } from 'zod'
import {
  CART_KEY,
  WISHLIST_KEY,
  MAX_LINES,
  MAX_QUANTITY,
  cartReducer,
  wishlistReducer,
  cartSchema,
  wishlistSchema,
  readStored,
  loadStored,
  type CartLine,
} from './state'

const quoteLine = z.object({
  variantId: z.string(),
  quantity: z.number().int(),
  status: z.enum(['available', 'insufficient', 'unavailable']),
  product: z
    .object({
      name: z.string(),
      slug: z.string(),
      price: z.number().int(),
      image: z.object({ path: z.string(), alt: z.string() }).nullable(),
    })
    .optional(),
  color: z.string().optional(),
  size: z.string().optional(),
  lineTotal: z.number().int().optional(),
})
const quoteSchema = z.object({
  data: z.array(quoteLine),
  subtotal: z.number().int().nonnegative(),
  currency: z.literal('PHP'),
})
export type Quote = z.infer<typeof quoteSchema>
async function requestQuote(
  lines: CartLine[],
  signal?: AbortSignal,
): Promise<Quote> {
  const response = await fetch('/api/cart/validate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lines }),
    signal,
  })
  if (!response.ok)
    throw new Error('Could not check your bag. Please try again.')
  const parsed = quoteSchema.safeParse(await response.json())
  if (!parsed.success)
    throw new Error('Could not check your bag. Please try again.')
  return parsed.data
}
type Shopping = {
  wishlist: string[]
  toggle: (slug: string) => void
  cart: CartLine[]
  setQuantity: (id: string, n: number) => void
  remove: (id: string) => void
  add: (id: string, trigger?: HTMLElement | null) => Promise<void>
  quote: Quote | null
  status: 'loading' | 'ready' | 'error'
  retry: () => void
  drawer: boolean
  open: () => void
  close: () => void
  restoreFocus: () => void
  persistenceError: boolean
  wishlistMessage: string
}
const Context = createContext<Shopping | null>(null)
export function useShopping() {
  const value = useContext(Context)
  if (!value) throw new Error('ShoppingProvider missing')
  return value
}
export function ShoppingProvider({ children }: { children: ReactNode }) {
  const [wishlist, setWishlist] = useState(() =>
    loadStored(WISHLIST_KEY, wishlistSchema, []),
  )
  const [cart, setCart] = useState(() => loadStored(CART_KEY, cartSchema, []))
  const [persistenceError, setPersistenceError] = useState(false)
  const [wishlistMessage, setWishlistMessage] = useState('')
  const [quote, setQuote] = useState<Quote | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [attempt, setAttempt] = useState(0)
  const [drawer, setDrawer] = useState(false)
  const cartRef = useRef(cart)
  const wishlistRef = useRef(wishlist)
  const revision = useRef(0)
  const applyCart = useCallback((next: CartLine[]) => {
    if (JSON.stringify(next) === JSON.stringify(cartRef.current)) return
    cartRef.current = next
    revision.current++
    setStatus(next.length ? 'loading' : 'ready')
    if (!next.length) setQuote({ data: [], subtotal: 0, currency: 'PHP' })
    setCart(next)
  }, [])
  const applyWishlist = useCallback((next: string[]) => {
    if (JSON.stringify(next) === JSON.stringify(wishlistRef.current)) return
    wishlistRef.current = next
    setWishlist(next)
  }, [])
  // Storage events are notifications: the event payload can already be stale.
  const reconcile = useCallback(
    (key: string | null) => {
      try {
        if (key === null || key === CART_KEY)
          applyCart(readStored(localStorage.getItem(CART_KEY), cartSchema, []))
        if (key === null || key === WISHLIST_KEY)
          applyWishlist(
            readStored(localStorage.getItem(WISHLIST_KEY), wishlistSchema, []),
          )
      } catch {
        setPersistenceError(true)
      }
    },
    [applyCart, applyWishlist],
  )
  const mutateCart = useCallback(
    (action: Parameters<typeof cartReducer>[1]) => {
      let base = cartRef.current
      try {
        base = readStored(localStorage.getItem(CART_KEY), cartSchema, [])
      } catch {
        setPersistenceError(true)
      }
      const next = cartReducer(base, action)
      try {
        localStorage.setItem(
          CART_KEY,
          JSON.stringify({ version: 1, data: next }),
        )
      } catch {
        setPersistenceError(true)
      }
      applyCart(next)
    },
    [applyCart],
  )
  const toggle = useCallback(
    (slug: string) => {
      let base = wishlistRef.current
      try {
        base = readStored(
          localStorage.getItem(WISHLIST_KEY),
          wishlistSchema,
          [],
        )
      } catch {
        setPersistenceError(true)
      }
      const next = wishlistReducer(base, { type: 'toggle', slug })
      if (next === base)
        setWishlistMessage(
          'Your wishlist is full. Remove a saved item before adding another.',
        )
      else setWishlistMessage('')
      try {
        if (next !== base)
          localStorage.setItem(
            WISHLIST_KEY,
            JSON.stringify({ version: 1, data: next }),
          )
      } catch {
        setPersistenceError(true)
      }
      applyWishlist(next)
    },
    [applyWishlist],
  )
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (
        event.storageArea !== localStorage ||
        ![null, CART_KEY, WISHLIST_KEY].includes(event.key)
      )
        return
      reconcile(event.key)
    }
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) reconcile(null)
      setAttempt((x) => x + 1)
    }
    window.addEventListener('storage', sync)
    window.addEventListener('pageshow', restored)
    return () => {
      window.removeEventListener('storage', sync)
      window.removeEventListener('pageshow', restored)
    }
  }, [reconcile])
  useEffect(() => {
    const controller = new AbortController()
    if (!cart.length) {
      setQuote({ data: [], subtotal: 0, currency: 'PHP' })
      setStatus('ready')
      return () => controller.abort()
    }
    setStatus('loading')
    const requestRevision = revision.current
    requestQuote(cart, controller.signal)
      .then((data) => {
        if (
          !controller.signal.aborted &&
          revision.current === requestRevision
        ) {
          setQuote(data)
          setStatus('ready')
        }
      })
      .catch(() => {
        if (!controller.signal.aborted && revision.current === requestRevision)
          setStatus('error')
      })
    return () => controller.abort()
  }, [cart, attempt])
  const focusRef = useRef<HTMLElement | null>(null)
  const addingRef = useRef(false)
  const add = useCallback(
    async (id: string, trigger?: HTMLElement | null) => {
      if (addingRef.current)
        throw new Error('An item is already being checked.')
      addingRef.current = true
      focusRef.current =
        trigger ??
        (document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null)
      try {
        reconcile(CART_KEY)
        const snapshot = cartRef.current
        const startRevision = revision.current
        const previous = cartRef.current.find((x) => x.variantId === id)
        if (
          (previous?.quantity ?? 0) >= MAX_QUANTITY ||
          (!previous && cartRef.current.length >= MAX_LINES)
        )
          throw new Error('Your bag has reached its limit.')
        const response = await requestQuote([
          { variantId: id, quantity: (previous?.quantity ?? 0) + 1 },
        ])
        if (response.data[0]?.status !== 'available')
          throw new Error(
            'This selection is unavailable in the requested quantity.',
          )
        reconcile(CART_KEY)
        if (revision.current !== startRevision || cartRef.current !== snapshot)
          throw new Error('Your bag changed. Please try again.')
        mutateCart({ type: 'add', id })
        setDrawer(true)
      } finally {
        addingRef.current = false
      }
    },
    [mutateCart, reconcile],
  )
  const restoreFocus = useCallback(() => focusRef.current?.focus(), [])
  const value: Shopping = {
    wishlist,
    toggle,
    cart,
    setQuantity: (id, quantity) =>
      mutateCart({ type: 'quantity', id, quantity }),
    remove: (id) => mutateCart({ type: 'remove', id }),
    add,
    quote,
    status,
    retry: () => setAttempt((x) => x + 1),
    drawer,
    open: () => {
      focusRef.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null
      setDrawer(true)
    },
    close: () => setDrawer(false),
    restoreFocus,
    persistenceError,
    wishlistMessage,
  }
  return (
    <Context.Provider value={value}>
      {persistenceError && (
        <p role="alert">
          Your browser could not save shopping data. Changes may be lost when
          you leave this page.
        </p>
      )}
      {wishlistMessage && <p role="status">{wishlistMessage}</p>}
      {children}
    </Context.Provider>
  )
}

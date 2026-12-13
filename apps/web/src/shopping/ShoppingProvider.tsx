import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useReducer,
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
}
const Context = createContext<Shopping | null>(null)
export function useShopping() {
  const value = useContext(Context)
  if (!value) throw new Error('ShoppingProvider missing')
  return value
}
export function ShoppingProvider({ children }: { children: ReactNode }) {
  const [wishlist, dispatchWishlist] = useReducer(
    wishlistReducer,
    undefined,
    () => loadStored(WISHLIST_KEY, wishlistSchema, []),
  )
  const [cart, dispatchCart] = useReducer(cartReducer, undefined, () =>
    loadStored(CART_KEY, cartSchema, []),
  )
  const [persistenceError, setPersistenceError] = useState(false)
  const [quote, setQuote] = useState<Quote | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [attempt, setAttempt] = useState(0)
  const [drawer, setDrawer] = useState(false)
  const initialCart = useRef(cart)
  const initialWishlist = useRef(wishlist)
  const cartRef = useRef(cart)
  const wishlistRef = useRef(wishlist)
  cartRef.current = cart
  wishlistRef.current = wishlist
  useEffect(() => {
    if (cart === initialCart.current) return
    try {
      localStorage.setItem(CART_KEY, JSON.stringify({ version: 1, data: cart }))
    } catch {
      setPersistenceError(true)
    }
  }, [cart])
  useEffect(() => {
    if (wishlist === initialWishlist.current) return
    try {
      localStorage.setItem(
        WISHLIST_KEY,
        JSON.stringify({ version: 1, data: wishlist }),
      )
    } catch {
      setPersistenceError(true)
    }
  }, [wishlist])
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.storageArea !== localStorage) return
      if (event.key === null) {
        dispatchCart({ type: 'replace', lines: [] })
        dispatchWishlist({ type: 'replace', slugs: [] })
        return
      }
      if (event.key === CART_KEY)
        dispatchCart({
          type: 'replace',
          lines: readStored(event.newValue, cartSchema, []),
        })
      if (event.key === WISHLIST_KEY)
        dispatchWishlist({
          type: 'replace',
          slugs: readStored(event.newValue, wishlistSchema, []),
        })
    }
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) {
        const restoredCart = loadStored(CART_KEY, cartSchema, [])
        const restoredWishlist = loadStored(WISHLIST_KEY, wishlistSchema, [])
        if (JSON.stringify(restoredCart) !== JSON.stringify(cartRef.current))
          dispatchCart({ type: 'replace', lines: restoredCart })
        if (
          JSON.stringify(restoredWishlist) !==
          JSON.stringify(wishlistRef.current)
        )
          dispatchWishlist({ type: 'replace', slugs: restoredWishlist })
      }
      setAttempt((x) => x + 1)
    }
    window.addEventListener('storage', sync)
    window.addEventListener('pageshow', restored)
    return () => {
      window.removeEventListener('storage', sync)
      window.removeEventListener('pageshow', restored)
    }
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    if (!cart.length) {
      setQuote({ data: [], subtotal: 0, currency: 'PHP' })
      setStatus('ready')
      return () => controller.abort()
    }
    setQuote(null)
    setStatus('loading')
    requestQuote(cart, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) {
          setQuote(data)
          setStatus('ready')
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus('error')
      })
    return () => controller.abort()
  }, [cart, attempt])
  const focusRef = useRef<HTMLElement | null>(null)
  const addingRef = useRef(false)
  const add = useCallback(async (id: string, trigger?: HTMLElement | null) => {
    if (addingRef.current) throw new Error('An item is already being checked.')
    addingRef.current = true
    focusRef.current =
      trigger ??
      (document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null)
    try {
      const snapshot = cartRef.current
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
      if (cartRef.current !== snapshot)
        throw new Error('Your bag changed. Please try again.')
      dispatchCart({ type: 'add', id })
      setDrawer(true)
    } finally {
      addingRef.current = false
    }
  }, [])
  const restoreFocus = useCallback(() => focusRef.current?.focus(), [])
  const value: Shopping = {
    wishlist,
    toggle: (slug) => dispatchWishlist({ type: 'toggle', slug }),
    cart,
    setQuantity: (id, quantity) =>
      dispatchCart({ type: 'quantity', id, quantity }),
    remove: (id) => dispatchCart({ type: 'remove', id }),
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
  }
  return (
    <Context.Provider value={value}>
      {persistenceError && (
        <p role="alert">
          Your browser could not save shopping data. Changes may be lost when
          you leave this page.
        </p>
      )}
      {children}
    </Context.Provider>
  )
}

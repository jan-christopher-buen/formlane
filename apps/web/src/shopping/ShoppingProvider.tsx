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
type AccountShopping = {
  id: string
  signOut: () => Promise<void>
  fetch: (url: string, options: RequestInit) => Promise<Response>
  request: (path: string, body: unknown, method?: string) => Promise<unknown>
}
const accountSnapshotSchema = z.object({
  version: z.number().int().nonnegative(),
  wishlist: wishlistSchema,
  cart: cartSchema,
})
const shoppingEvent = 'formlane.account-shopping.changed'
export function ShoppingProvider({
  children,
  account,
}: {
  children: ReactNode
  account?: AccountShopping
}) {
  const [wishlist, setWishlist] = useState(() =>
    account ? [] : loadStored(WISHLIST_KEY, wishlistSchema, []),
  )
  const [cart, setCart] = useState(() =>
    account ? [] : loadStored(CART_KEY, cartSchema, []),
  )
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
  const serverVersion = useRef(-1)
  const mounted = useRef(true)
  const queue = useRef<Promise<void>>(Promise.resolve())
  const [accountReady, setAccountReady] = useState(!account)
  const [accountError, setAccountError] = useState(false)
  const [accountAttempt, setAccountAttempt] = useState(0)
  const applyAccount = useCallback(
    (data: unknown) => {
      const snapshot = accountSnapshotSchema.parse(data)
      if (!mounted.current || snapshot.version < serverVersion.current) return
      serverVersion.current = snapshot.version
      applyWishlist(snapshot.wishlist)
      applyCart(snapshot.cart)
      setAccountReady(true)
      setAccountError(false)
    },
    [applyCart, applyWishlist],
  )
  const refreshAccount = useCallback(
    async (signal?: AbortSignal) => {
      if (!account) return
      const response = await account.fetch('/api/auth/shopping', {
        cache: 'no-store',
        signal,
        headers: account ? { 'X-Formlane-Account': account.id } : {},
      })
      if (!response.ok)
        throw new Error(
          'Could not load account shopping data. Please try again.',
        )
      applyAccount(await response.json())
    },
    [applyAccount, account],
  )
  useEffect(() => {
    mounted.current = true
    if (!account)
      return () => {
        mounted.current = false
      }
    const controller = new AbortController()
    void refreshAccount(controller.signal).catch(() => {
      if (!controller.signal.aborted) setAccountError(true)
    })
    const sync = (event: StorageEvent) => {
      if (event.key === shoppingEvent)
        void refreshAccount().catch(() => setAccountError(true))
    }
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted)
        void refreshAccount().catch(() => setAccountError(true))
    }
    window.addEventListener('storage', sync)
    window.addEventListener('pageshow', restored)
    return () => {
      mounted.current = false
      controller.abort()
      window.removeEventListener('storage', sync)
      window.removeEventListener('pageshow', restored)
    }
  }, [account, refreshAccount, accountAttempt])
  const accountMutation = useCallback(
    (path: string, body: () => unknown) => {
      if (!account || !accountReady) {
        setWishlistMessage(
          'Account shopping data is still loading. Please try again.',
        )
        return Promise.reject(
          new Error('Account shopping data is still loading.'),
        )
      }
      const next = queue.current
        .catch(() => {})
        .then(async () => {
          if (!mounted.current)
            throw new Error('Your session changed. Please retry.')
          const result = await account.request(path, body())
          if (!mounted.current) return
          applyAccount(result)
          try {
            localStorage.setItem(shoppingEvent, crypto.randomUUID())
          } catch {
            /* Refresh on navigation. */
          }
        })
      queue.current = next.catch((error) => {
        if (mounted.current)
          setWishlistMessage(
            error instanceof Error
              ? error.message
              : 'Could not update your shopping data.',
          )
      })
      return next
    },
    [account, accountReady, applyAccount],
  )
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
      if (account) {
        if (action.type === 'replace') return
        const previous = cartRef.current.find((x) => x.variantId === action.id)
        const operation =
          action.type === 'remove'
            ? 'remove'
            : action.type === 'add'
              ? 'add'
              : action.quantity > (previous?.quantity ?? 0)
                ? 'add'
                : 'decrement'
        void accountMutation('/shopping/cart', () => ({
          variantId: action.id,
          action: operation,
        })).catch(() => {})
        return
      }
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
    [account, accountMutation, applyCart],
  )
  const toggle = useCallback(
    (slug: string) => {
      if (account) {
        void accountMutation('/shopping/wishlist', () => ({
          slug,
          action: wishlistRef.current.includes(slug) ? 'remove' : 'add',
        })).catch(() => {})
        return
      }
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
    [account, accountMutation, applyWishlist],
  )
  useEffect(() => {
    if (account) return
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
  }, [reconcile, account])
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
        if (account) {
          await accountMutation('/shopping/cart', () => ({
            variantId: id,
            action: 'add',
          }))
          setDrawer(true)
          return
        }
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
    [account, accountMutation, mutateCart, reconcile],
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
      {account && (!accountReady || accountError) ? (
        <div role={accountError ? 'alert' : 'status'}>
          {accountError ? (
            <>
              Account shopping data is unavailable.{' '}
              <button
                onClick={() => {
                  setAccountError(false)
                  setAccountReady(false)
                  setAccountAttempt((value) => value + 1)
                }}
              >
                Try again
              </button>{' '}
              <button
                onClick={() =>
                  void account
                    .signOut()
                    .catch(() =>
                      setWishlistMessage(
                        'Could not sign out. Please try again.',
                      ),
                    )
                }
              >
                Sign out
              </button>
            </>
          ) : (
            'Loading account shopping data…'
          )}
        </div>
      ) : (
        children
      )}
    </Context.Provider>
  )
}

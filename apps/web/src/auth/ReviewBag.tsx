import { useCallback, useEffect, useRef, useState } from 'react'
import { z } from 'zod'
import { price } from '../api'
import { useAuth } from './AuthProvider'
import {
  CART_KEY,
  WISHLIST_KEY,
  cartSchema,
  wishlistSchema,
  loadStored,
} from '../shopping/state'
import styles from './ReviewBag.module.css'
const guestSchema = z.object({ wishlist: wishlistSchema, cart: cartSchema })
type Guest = z.infer<typeof guestSchema>
const line = z.object({
  variantId: z.string(),
  quantity: z.number(),
  status: z.string(),
  product: z
    .object({
      name: z.string(),
      slug: z.string(),
      price: z.number(),
      image: z.object({ path: z.string(), alt: z.string() }).nullable(),
    })
    .optional(),
  color: z.string().optional(),
  size: z.string().optional(),
  lineTotal: z.number().optional(),
})
const quote = z.object({ data: z.array(line), subtotal: z.number() })
const previewSchema = z.object({
  version: z.number(),
  account: guestSchema,
  guest: guestSchema,
  combined: z.object({
    wishlist: z.array(z.string()).max(200),
    cart: z
      .array(
        z.object({
          variantId: z.string(),
          quantity: z.number().int().positive(),
        }),
      )
      .max(100),
    conflicts: z.array(z.string()),
  }),
  quote: quote.nullable(),
})
const legacyKey = 'formlane.shopping-import.v1'
const accountKey = (id: string) => `formlane.shopping-import.v2.${id}`
const recordSchema = z.object({
  customerId: z.string(),
  snapshot: z.string(),
  key: z.string(),
  completed: z.boolean().optional(),
})
function readAttempt(customerId: string) {
  const key = accountKey(customerId)
  const raw = localStorage.getItem(key)
  if (raw) {
    const record = recordSchema.parse(JSON.parse(raw))
    if (record.customerId !== customerId)
      throw new Error('The saved import belongs to another account.')
    return { storageKey: key, record }
  }
  const old = localStorage.getItem(legacyKey)
  if (!old) return null
  try {
    const parsed = recordSchema.safeParse(JSON.parse(old))
    return parsed.success && parsed.data.customerId === customerId
      ? { storageKey: legacyKey, record: parsed.data }
      : null
  } catch {
    return null
  }
}
function snapshot(): Guest {
  return {
    wishlist: loadStored(WISHLIST_KEY, wishlistSchema, []),
    cart: loadStored(CART_KEY, cartSchema, []),
  }
}
function encode(data: Guest) {
  return JSON.stringify({
    wishlist: [...data.wishlist].sort(),
    cart: [...data.cart].sort((a, b) => a.variantId.localeCompare(b.variantId)),
  })
}
async function quoteLines(cart: Guest['cart']) {
  if (!cart.length) return { data: [], subtotal: 0 }
  const r = await fetch('/api/cart/validate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lines: cart }),
  })
  if (!r.ok) throw new Error('Could not load item details.')
  return quote.parse(await r.json())
}
export function ReviewBag() {
  const { customer, request } = useAuth()
  const [guest, setGuest] = useState(snapshot)
  const mounted = useRef(false)
  const inFlight = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const [data, setData] = useState<z.infer<typeof previewSchema> | null>(null)
  const [deviceQuote, setDeviceQuote] = useState<z.infer<typeof quote> | null>(
    null,
  )
  const [accountQuote, setAccountQuote] = useState<z.infer<
    typeof quote
  > | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState('')
  const [blocked, setBlocked] = useState(false)
  const [previous, setPrevious] = useState<Guest | null>(null)
  const load = useCallback(
    async (current: Guest) => {
      if (!customer) return
      setError('')
      setData(null)
      try {
        const attempt = readAttempt(customer.id)
        if (attempt && attempt.record.snapshot !== encode(current)) {
          const prior = guestSchema.parse(JSON.parse(attempt.record.snapshot))
          setPrevious(prior)
          setBlocked(true)
          setError(
            'Device items changed after an earlier import attempt. You can review that attempt before starting another. Current device items will be kept.',
          )
          return
        }
        setPrevious(null)
        setBlocked(false)
        const p = previewSchema.parse(
          await request('/shopping/preview', current, 'POST', customer.id),
        )
        const [d, a] = await Promise.all([
          quoteLines(current.cart),
          quoteLines(p.account.cart),
        ])
        setData(p)
        setDeviceQuote(d)
        setAccountQuote(a)
      } catch (e) {
        setError(
          e instanceof Error
            ? e.message
            : 'Could not load your shopping review. Please try again.',
        )
      }
    },
    [customer, request],
  )
  useEffect(() => {
    void load(guest)
  }, [load, guest])
  async function combine() {
    if (!customer || !data || inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError('')
    try {
      const serialized = encode(guest)
      const attempt = readAttempt(customer.id)
      if (attempt && attempt.record.snapshot !== serialized)
        throw new Error('Device items changed. Review them before combining.')
      const key = attempt?.record.key || crypto.randomUUID()
      const storageKey = attempt?.storageKey || accountKey(customer.id)
      if (!attempt)
        localStorage.setItem(
          storageKey,
          JSON.stringify({
            customerId: customer.id,
            snapshot: serialized,
            key,
          }),
        )
      await request(
        '/shopping/combine',
        { guest, version: data.version, key },
        'POST',
        customer.id,
      )
      if (!mounted.current) return
      const latest = snapshot()
      const currentAttempt = readAttempt(customer.id)
      if (
        !currentAttempt ||
        currentAttempt.storageKey !== storageKey ||
        currentAttempt.record.key !== key
      )
        throw new Error(
          'The import record changed. Device items have been preserved.',
        )
      if (encode(latest) === serialized) {
        localStorage.removeItem(CART_KEY)
        localStorage.removeItem(WISHLIST_KEY)
        localStorage.removeItem(storageKey)
        setResult('Your device items were combined with your account.')
      } else {
        localStorage.removeItem(storageKey)
        setBlocked(true)
        setResult(
          'Your account was updated. Newer device changes are preserved. Review them carefully before another import, as they may include items already combined.',
        )
      }
      try {
        localStorage.setItem(
          'formlane.account-shopping.changed',
          crypto.randomUUID(),
        )
      } catch {
        /* Reload on navigation. */
      }
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'Could not combine your items. Please try again.',
      )
    } finally {
      inFlight.current = false
      if (mounted.current) setBusy(false)
    }
  }
  return (
    <section className={styles.page}>
      <h1>Review your bag</h1>
      <p className={styles.intro}>
        You have items on this device and in your account.
      </p>
      {error && <p role="alert">{error}</p>}
      {error && !blocked && (
        <button type="button" onClick={() => void load(guest)}>
          Refresh review
        </button>
      )}
      {previous && blocked && !result && (
        <button
          type="button"
          onClick={() => {
            setGuest(previous)
            setPrevious(null)
          }}
        >
          Review earlier import attempt
        </button>
      )}
      {result ? (
        <p role="status">
          {result} <a href="/cart">View shopping bag</a>
        </p>
      ) : !data ? (
        <p role="status">
          {blocked
            ? 'Review required.'
            : error
              ? 'Review unavailable.'
              : 'Loading your shopping review…'}
        </p>
      ) : (
        <div className={styles.layout}>
          <div>
            <h2>On this device</h2>
            <Lines data={deviceQuote} />
            <p>
              {guest.wishlist.length} saved{' '}
              {guest.wishlist.length === 1 ? 'item' : 'items'} on this device.
            </p>
            <h2>In your account</h2>
            <Lines data={accountQuote} />
            <p>
              {data.account.wishlist.length} saved{' '}
              {data.account.wishlist.length === 1 ? 'item' : 'items'} in your
              account.
            </p>
            <p>Your saved items will be combined without duplicates.</p>
          </div>
          <aside>
            <h2>Combined bag</h2>
            <p>
              {data.combined.cart.reduce((n, x) => n + x.quantity, 0)} items
            </p>
            <p className={styles.total}>
              Subtotal{' '}
              <span>{data.quote ? price(data.quote.subtotal) : '—'}</span>
            </p>
            {data.combined.conflicts.map((x) => (
              <p role="alert" key={x}>
                {x}
              </p>
            ))}
            <button
              disabled={busy || blocked || data.combined.conflicts.length > 0}
              onClick={() => void combine()}
            >
              {busy ? 'Combining…' : 'Combine bags'}
            </button>
            <a href="/account">Decide later</a>
          </aside>
        </div>
      )}
    </section>
  )
}
function Lines({ data }: { data: z.infer<typeof quote> | null }) {
  if (!data) return <p>Loading items…</p>
  if (!data.data.length) return <p>No bag items.</p>
  return (
    <div>
      {data.data.map((x) => (
        <article className={styles.row} key={x.variantId}>
          {x.product?.image && (
            <img src={x.product.image.path} alt="" width="400" height="400" />
          )}
          <div>
            <strong>{x.product?.name || 'Unavailable item'}</strong>
            <p>
              {x.color} / {x.size} · Quantity {x.quantity}
            </p>
            {x.status !== 'available' && (
              <p>
                Unavailable in the requested quantity; excluded from subtotal.
              </p>
            )}
          </div>
          <span>{x.lineTotal === undefined ? '—' : price(x.lineTotal)}</span>
        </article>
      ))}
    </div>
  )
}

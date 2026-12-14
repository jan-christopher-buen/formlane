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
import { overlapKeys, resolveImport, type Resolution } from './resolveImport'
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
  const storageRevision = useRef(0)
  const loadRevision = useRef(0)
  useEffect(() => {
    mounted.current = true
    const changed = (event: StorageEvent) => {
      if (
        event.key === null ||
        event.key === CART_KEY ||
        event.key === WISHLIST_KEY
      )
        storageRevision.current++
    }
    window.addEventListener('storage', changed)
    return () => {
      mounted.current = false
      loadRevision.current++
      window.removeEventListener('storage', changed)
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
  const [pendingCheck, setPendingCheck] = useState(false)
  const [previous, setPrevious] = useState<Guest | null>(null)
  const [resolution, setResolution] = useState<{
    imported: Guest
    current: Guest
    storageKey: string
    key: string
  } | null>(null)
  const [choices, setChoices] = useState<Resolution>({})
  const [resolutionQuote, setResolutionQuote] = useState<z.infer<
    typeof quote
  > | null>(null)
  useEffect(() => {
    if (!resolution) return
    let active = true
    void quoteLines(resolution.current.cart)
      .then((value) => {
        if (active) setResolutionQuote(value)
      })
      .catch(() => {
        if (active) setResolutionQuote(null)
      })
    return () => {
      active = false
    }
  }, [resolution])
  const load = useCallback(
    async (current: Guest) => {
      if (!customer) return
      const revision = ++loadRevision.current
      setError('')
      setData(null)
      setPendingCheck(false)
      try {
        const attempt = readAttempt(customer.id)
        if (attempt) {
          const prior = guestSchema.parse(JSON.parse(attempt.record.snapshot))
          const status = z
            .object({ status: z.enum(['completed', 'missing', 'conflict']) })
            .parse(
              await request(
                '/shopping/import-status',
                { guest: prior, key: attempt.record.key },
                'POST',
                customer.id,
              ),
            ).status
          if (!mounted.current || revision !== loadRevision.current) return
          const latestAttempt = readAttempt(customer.id)
          if (
            !latestAttempt ||
            latestAttempt.storageKey !== attempt.storageKey ||
            latestAttempt.record.key !== attempt.record.key ||
            latestAttempt.record.snapshot !== attempt.record.snapshot
          )
            throw new Error(
              'The import record changed. Refresh the review; device items have been preserved.',
            )
          if (
            status === 'conflict' ||
            (status === 'missing' && attempt.record.completed)
          ) {
            setBlocked(true)
            throw new Error(
              'The saved import could not be verified. Device items have been preserved; please try again later.',
            )
          }
          if (status === 'completed') {
            setResolution({
              imported: prior,
              current: snapshot(),
              storageKey: attempt.storageKey,
              key: attempt.record.key,
            })
            setPrevious(null)
            setChoices({})
            setBlocked(true)
            setResult(
              'Your earlier import was completed. Resolve overlapping device items before another import.',
            )
            return
          }
          setPendingCheck(true)
        }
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
        if (!mounted.current || revision !== loadRevision.current) return
        setData(p)
        setDeviceQuote(d)
        setAccountQuote(a)
      } catch (e) {
        if (!mounted.current || revision !== loadRevision.current) return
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
      const startRevision = storageRevision.current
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
      if (
        !attempt &&
        storageRevision.current === startRevision &&
        encode(latest) === serialized
      ) {
        localStorage.removeItem(CART_KEY)
        localStorage.removeItem(WISHLIST_KEY)
        localStorage.removeItem(storageKey)
        setResult('Your device items were combined with your account.')
      } else {
        localStorage.setItem(
          storageKey,
          JSON.stringify({
            customerId: customer.id,
            snapshot: serialized,
            key,
            completed: true,
          }),
        )
        setResolution({ imported: guest, current: latest, storageKey, key })
        setBlocked(true)
        setResult(
          'Your account was updated. Resolve overlapping device items before another import.',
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
      {new URLSearchParams(window.location.search).get('returnTo') ===
        '/checkout' && (
        <p>
          <a href="/checkout">Continue to checkout</a>
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {error && (!blocked || !previous) && (
        <button type="button" onClick={() => void load(guest)}>
          Refresh review
        </button>
      )}
      {pendingCheck && data && (
        <button type="button" onClick={() => void load(guest)}>
          Check earlier import again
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
      {resolution && (
        <section
          className={styles.resolution}
          aria-label="Resolve overlapping device items"
        >
          <h2>Resolve device items</h2>
          <p>
            Choose whether each overlapping item is new or includes items
            already combined. Other device items will be kept.
          </p>
          {overlapKeys(resolution.imported, resolution.current).map((item) => (
            <label key={item}>
              {item.startsWith('cart:')
                ? `${variantLabel(
                    resolutionQuote?.data.find(
                      (line) => line.variantId === item.slice(5),
                    ),
                    item.slice(5),
                  )}: ${resolution.current.cart.find((line) => line.variantId === item.slice(5))?.quantity} on device, ${resolution.imported.cart.find((line) => line.variantId === item.slice(5))?.quantity} previously combined`
                : `Saved item ${item.slice(9)}`}
              <select
                value={choices[item] || ''}
                onChange={(event) =>
                  setChoices((old) => ({
                    ...old,
                    [item]: event.target.value as 'keep' | 'subtract',
                  }))
                }
              >
                <option value="">Choose an option</option>
                <option value="keep">Keep all as new device items</option>
                <option value="subtract">
                  Remove the previously combined amount
                </option>
              </select>
            </label>
          ))}
          <button
            type="button"
            onClick={() => {
              try {
                if (encode(snapshot()) !== encode(resolution.current))
                  throw new Error(
                    'Device items changed again. Reload the review before resolving.',
                  )
                const attempt = customer && readAttempt(customer.id)
                if (
                  !attempt ||
                  attempt.storageKey !== resolution.storageKey ||
                  attempt.record.key !== resolution.key ||
                  attempt.record.snapshot !== encode(resolution.imported)
                )
                  throw new Error(
                    'The import record changed. Reload the review before resolving.',
                  )
                const next = resolveImport(
                  resolution.imported,
                  resolution.current,
                  choices,
                )
                localStorage.setItem(
                  WISHLIST_KEY,
                  JSON.stringify({ version: 1, data: next.wishlist }),
                )
                localStorage.setItem(
                  CART_KEY,
                  JSON.stringify({ version: 1, data: next.cart }),
                )
                localStorage.removeItem(resolution.storageKey)
                setResolution(null)
                setResult(
                  'Device items were updated. Review them before combining again.',
                )
                setError('')
              } catch (e) {
                setError(
                  e instanceof Error
                    ? e.message
                    : 'Could not update device items.',
                )
              }
            }}
          >
            Save device choices
          </button>
        </section>
      )}
      {result ? (
        <p role="status">
          {result} <a href="/cart">View shopping bag</a>{' '}
          {new URLSearchParams(window.location.search).get('returnTo') ===
            '/checkout' && <a href="/checkout">Continue to checkout</a>}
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
function variantLabel(item: z.infer<typeof line> | undefined, id: string) {
  if (!item?.product?.name) return `Bag variant ${id}`
  const options = [item.color, item.size].filter(Boolean).join(' / ')
  return `${item.product.name} — ${options || `variant ${id}`}`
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

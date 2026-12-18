import { useEffect, useRef, useState, type FormEvent } from 'react'
import { z } from 'zod'
import { RequestError, useAuth } from '../auth/AuthProvider'
import { ResponsiveImage } from '../components/ResponsiveImage'
import styles from './Inventory.module.css'

const option = z.object({ id: z.string(), name: z.string() })
const itemSchema = z.object({
  quantity: z.number().int().nonnegative(),
  version: z.number().int().positive(),
  variant: z.object({
    id: z.string(),
    sku: z.string(),
    active: z.boolean(),
    color: option,
    size: z.object({ name: z.string() }),
    product: z.object({
      name: z.string(),
      status: z.string(),
      category: option,
      images: z.array(z.object({ path: z.string(), alt: z.string() })).max(1),
    }),
  }),
})
const pagination = z.object({
  page: z.number().int(),
  totalPages: z.number().int(),
  total: z.number().int(),
})
const listSchema = z.object({
  data: z.array(itemSchema),
  pagination,
  summary: z.object({
    inStock: z.number().int(),
    low: z.number().int(),
    out: z.number().int(),
  }),
})
const movement = z.object({
  id: z.string(),
  quantityBefore: z.number().int(),
  adjustment: z.number().int(),
  quantityAfter: z.number().int(),
  resultingVersion: z.number().int().nullable(),
  reason: z.string(),
  actorKind: z.string(),
  actorId: z.string().nullable(),
  reference: z.string().nullable(),
  createdAt: z.string(),
})
const detailSchema = z.object({
  data: itemSchema,
  movements: z.array(movement),
  pagination,
})
const metaSchema = z.object({ data: z.object({ categories: z.array(option) }) })
type Item = z.infer<typeof itemSchema>
type Detail = z.infer<typeof detailSchema>
type Intent = {
  version: number
  adjustment: number
  reason: string
  notes: string
  idempotencyKey: string
}
function Thumbnail({ item }: { item: Item }) {
  const image = item.variant.product.images[0]
  return (
    <div className={styles.thumbnail}>
      {image ? (
        <ResponsiveImage
          path={image.path}
          alt={image.alt}
          fallback={<span>Image unavailable</span>}
        />
      ) : (
        <span>No image</span>
      )}
    </div>
  )
}
const status = (n: number) =>
  n === 0 ? 'Out of stock' : n <= 5 ? 'Low stock' : 'In stock'
function params() {
  return new URLSearchParams(location.search)
}
export function Inventory() {
  const auth = useAuth(),
    account = auth.customer!.id
  const [query, setQuery] = useState(() => location.search),
    [search, setSearch] = useState(() => params().get('search') ?? '')
  const [data, setData] = useState<z.infer<typeof listSchema> | null>(null),
    [categories, setCategories] = useState<z.infer<typeof option>[]>([])
  const [error, setError] = useState(''),
    [loading, setLoading] = useState(true),
    [retry, setRetry] = useState(0)
  const [selected, setSelected] = useState<Item | null>(null)
  const opener = useRef<HTMLButtonElement | null>(null)
  const restoreId = useRef<string | null>(null)
  useEffect(() => {
    if (selected || loading || !restoreId.current) return
    const target = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[data-inventory-variant]'),
    ).find((button) => button.dataset.inventoryVariant === restoreId.current)
    ;(target ?? opener.current)?.focus()
    restoreId.current = null
  }, [selected, loading, data])
  const change = (key: string, value: string) => {
    const p = params()
    if (value) p.set(key, value)
    else p.delete(key)
    if (key !== 'page') p.delete('page')
    const next = p.toString()
    if (`?${next}` === location.search || (!next && !location.search)) return
    history.pushState(null, '', location.pathname + (next ? `?${next}` : ''))
    setQuery(location.search)
  }
  useEffect(() => {
    const pop = () => {
      setQuery(location.search)
      setSearch(params().get('search') ?? '')
    }
    addEventListener('popstate', pop)
    return () => removeEventListener('popstate', pop)
  }, [])
  useEffect(() => {
    const timer = setTimeout(() => {
      if (search !== (params().get('search') ?? ''))
        change('search', search.trim())
    }, 350)
    return () => clearTimeout(timer)
  }, [search])
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    void auth
      .authenticatedFetch(
        `/api/auth/admin/inventory${query}`,
        { signal: controller.signal, cache: 'no-store' },
        account,
      )
      .then(async (r) => {
        if (!r.ok)
          throw new Error(
            r.status === 403
              ? 'Administrator access is required.'
              : 'Unable to load inventory.',
          )
        const next = listSchema.parse(await r.json())
        if (!controller.signal.aborted) {
          setData(next)
          setLoading(false)
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setError(e instanceof Error ? e.message : 'Unable to load inventory.')
          setLoading(false)
        }
      })
    return () => controller.abort()
  }, [query, retry, account, auth.authenticatedFetch])
  useEffect(() => {
    const controller = new AbortController()
    void auth
      .authenticatedFetch(
        '/api/auth/admin/product-metadata',
        { signal: controller.signal, cache: 'no-store' },
        account,
      )
      .then(async (r) => {
        if (!r.ok) throw Error()
        const m = metaSchema.parse(await r.json())
        if (!controller.signal.aborted) setCategories(m.data.categories)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [account, auth.authenticatedFetch])
  const p = new URLSearchParams(query)
  return (
    <div className={styles.layout}>
      <section className={styles.main}>
        <h1>Inventory</h1>
        <div
          className={styles.summary}
          aria-label="Active product and variant stock summary"
        >
          {[
            ['In stock', data?.summary.inStock],
            ['Low stock', data?.summary.low],
            ['Out of stock', data?.summary.out],
          ].map(([label, count]) => (
            <div key={label}>
              <span>{label}</span>
              <strong>{count ?? '—'}</strong>
            </div>
          ))}
        </div>
        <p>Summary counts include active variants of published products.</p>
        <div className={styles.filters}>
          <label>
            Search by product or SKU
            <input
              value={search}
              maxLength={100}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <label>
            Category
            <select
              value={p.get('category') ?? ''}
              onChange={(e) => change('category', e.target.value)}
            >
              <option value="">All categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Stock
            <select
              value={p.get('stock') ?? 'all'}
              onChange={(e) => change('stock', e.target.value)}
            >
              <option value="all">All stock</option>
              <option value="in">In stock</option>
              <option value="low">Low stock</option>
              <option value="out">Out of stock</option>
            </select>
          </label>
          <label>
            Sort by
            <select
              value={p.get('sort') ?? 'name'}
              onChange={(e) => change('sort', e.target.value)}
            >
              <option value="name">Product</option>
              <option value="sku">SKU</option>
              <option value="quantity">Quantity</option>
            </select>
          </label>
          <label>
            Direction
            <select
              value={p.get('direction') ?? 'asc'}
              onChange={(e) => change('direction', e.target.value)}
            >
              <option value="asc">Ascending</option>
              <option value="desc">Descending</option>
            </select>
          </label>
        </div>
        {loading && <p role="status">Loading inventory…</p>}
        {error && (
          <div role="alert">
            {error}{' '}
            <button onClick={() => setRetry((n) => n + 1)}>Retry</button>
          </div>
        )}
        {!loading && !error && data && (
          <>
            {data.data.length === 0 ? (
              <p>
                {p.get('search') ||
                p.get('category') ||
                (p.get('stock') && p.get('stock') !== 'all')
                  ? 'No variants match these filters.'
                  : 'No inventory variants yet.'}
              </p>
            ) : (
              <div className={styles.rows}>
                {data.data.map((item) => (
                  <article className={styles.row} key={item.variant.id}>
                    <Thumbnail item={item} />
                    <div>
                      <strong>{item.variant.product.name}</strong>
                      <div>
                        {item.variant.color.name} / {item.variant.size.name}
                      </div>
                      <small>
                        {!item.variant.active && 'Inactive variant '}
                        {item.variant.product.status !== 'ACTIVE' &&
                          `${item.variant.product.status.toLowerCase()} product`}
                      </small>
                    </div>
                    <span>{item.variant.sku}</span>
                    <span>
                      <strong>{item.quantity} units</strong>
                      <br />
                      {status(item.quantity)}
                    </span>
                    <button
                      data-inventory-variant={item.variant.id}
                      disabled={selected !== null}
                      onClick={(e) => {
                        opener.current = e.currentTarget
                        restoreId.current = item.variant.id
                        setSelected(item)
                      }}
                    >
                      Adjust stock
                    </button>
                  </article>
                ))}
              </div>
            )}
            <div className={styles.pages}>
              <span>{data.pagination.total} variants</span>
              <button
                disabled={data.pagination.page <= 1}
                onClick={() => change('page', String(data.pagination.page - 1))}
              >
                Previous
              </button>
              <span>
                Page {data.pagination.page} of{' '}
                {Math.max(data.pagination.totalPages, 1)}
              </span>
              <button
                disabled={data.pagination.page >= data.pagination.totalPages}
                onClick={() => change('page', String(data.pagination.page + 1))}
              >
                Next
              </button>
            </div>
          </>
        )}
      </section>
      {selected && (
        <Adjustment
          key={selected.variant.id}
          item={selected}
          onClose={() => {
            setSelected(null)
          }}
          onSuccess={() => setRetry((n) => n + 1)}
        />
      )}
    </div>
  )
}
function Adjustment({
  item,
  onClose,
  onSuccess,
}: {
  item: Item
  onClose: () => void
  onSuccess: () => void
}) {
  const auth = useAuth(),
    account = auth.customer!.id,
    key = `formlane-inventory-intent:${account}:${item.variant.id}`
  const [detail, setDetail] = useState<Detail | null>(null),
    [page, setPage] = useState(1),
    [reload, setReload] = useState(0)
  const [direction, setDirection] = useState('add'),
    [quantity, setQuantity] = useState(''),
    [reason, setReason] = useState(''),
    [notes, setNotes] = useState('')
  const [intent, setIntent] = useState<Intent | null>(() => {
    try {
      const value = sessionStorage.getItem(key)
      return value ? (JSON.parse(value) as Intent) : null
    } catch {
      return null
    }
  })
  const [error, setError] = useState(''),
    [success, setSuccess] = useState(''),
    [busy, setBusy] = useState(false),
    [review, setReview] = useState(false)
  const first = useRef<HTMLInputElement>(null),
    inFlight = useRef(false),
    panel = useRef<HTMLElement>(null)
  const dirty = !!(quantity || reason || notes || intent)
  useEffect(() => {
    if (detail) first.current?.focus()
  }, [detail?.data.variant.id])
  useEffect(() => {
    if (intent && !quantity && !reason && !notes) {
      setDirection(intent.adjustment < 0 ? 'remove' : 'add')
      setQuantity(String(Math.abs(intent.adjustment)))
      setReason(intent.reason)
      setNotes(intent.notes)
    }
  }, [intent, quantity, reason, notes])
  useEffect(() => {
    const unload = (event: BeforeUnloadEvent) => {
      if (dirty) {
        event.preventDefault()
        event.returnValue = ''
      }
    }
    addEventListener('beforeunload', unload)
    return () => removeEventListener('beforeunload', unload)
  }, [dirty])
  const close = () => {
    if (busy) return
    if (dirty && !confirm('Discard the current adjustment draft?')) return
    onClose()
  }
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        close()
      }
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  })
  useEffect(() => {
    const c = new AbortController()
    setError('')
    void auth
      .authenticatedFetch(
        `/api/auth/admin/inventory/${encodeURIComponent(item.variant.id)}?page=${page}`,
        { signal: c.signal, cache: 'no-store' },
        account,
      )
      .then(async (r) => {
        if (!r.ok)
          throw Error(
            r.status === 403
              ? 'Administrator access is required.'
              : 'Unable to load stock and history.',
          )
        const next = detailSchema.parse(await r.json())
        if (!c.signal.aborted) setDetail(next)
      })
      .catch((e) => {
        if (!c.signal.aborted)
          setError(e instanceof Error ? e.message : 'Unable to load stock.')
      })
    return () => c.abort()
  }, [account, auth.authenticatedFetch, item.variant.id, page, reload])
  const amount = Number(quantity),
    adjustment = direction === 'add' ? amount : -amount,
    after = detail ? detail.data.quantity + adjustment : NaN
  const valid =
    /^\d+$/.test(quantity) &&
    Number.isSafeInteger(amount) &&
    amount > 0 &&
    amount <= 2147483647 &&
    after >= 0 &&
    after <= 2147483647 &&
    !!reason.trim() &&
    reason.trim().length <= 100 &&
    notes.trim().length <= 500
  const send = async (payload: Intent) => {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError('')
    try {
      const result = await auth.request(
        `/admin/inventory/${encodeURIComponent(item.variant.id)}/adjustments`,
        payload,
        'POST',
        account,
        true,
      )
      z.object({
        data: z.object({
          inventory: z.object({
            quantity: z.number().int().nonnegative(),
            version: z.number().int().positive(),
          }),
          replayed: z.boolean(),
        }),
      }).parse(result)
      sessionStorage.removeItem(key)
      setIntent(null)
      setQuantity('')
      setReason('')
      setNotes('')
      setSuccess('Stock adjustment saved.')
      setReload((n) => n + 1)
      onSuccess()
    } catch (e) {
      if (e instanceof RequestError && e.status === 409) {
        sessionStorage.removeItem(key)
        setIntent(null)
        setReview(true)
        setDetail(null)
        setError(
          'Stock changed or this request conflicts. Review the latest stock before submitting again.',
        )
        setReload((n) => n + 1)
      } else if (
        e instanceof RequestError &&
        (e.status === 401 || e.status === 403)
      ) {
        setIntent(payload)
        setError(
          'Your session or administrator access needs attention. The original request is retained for a safe retry.',
        )
      } else if (
        e instanceof RequestError &&
        e.status >= 400 &&
        e.status < 500 &&
        e.status !== 408 &&
        e.status !== 429
      ) {
        sessionStorage.removeItem(key)
        setIntent(null)
        setError(e.message)
      } else {
        setIntent(payload)
        setError(
          'The result is uncertain. Retry the same adjustment to safely check its outcome.',
        )
      }
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (busy || !detail || review) return
    if (intent) {
      void send(intent)
      return
    }
    if (!valid) {
      setError(
        'Enter a positive whole quantity, a reason, and a valid resulting stock.',
      )
      first.current?.focus()
      return
    }
    if (
      !confirm(
        `Confirm adjustment from ${detail.data.quantity} to ${after} units?`,
      )
    )
      return
    const payload = {
      version: detail.data.version,
      adjustment,
      reason: reason.trim(),
      notes: notes.trim(),
      idempotencyKey: crypto.randomUUID(),
    }
    sessionStorage.setItem(key, JSON.stringify(payload))
    setIntent(payload)
    void send(payload)
  }
  const current = detail?.data ?? item
  return (
    <aside ref={panel} className={styles.panel} aria-label="Adjust stock">
      <div className={styles.panelTitle}>
        <h2>Adjust stock</h2>
        <button aria-label="Close adjustment" onClick={close}>
          ×
        </button>
      </div>
      <div className={styles.product}>
        <Thumbnail item={current} />
        <div>
          <strong>{current.variant.product.name}</strong>
          <p>
            {current.variant.color.name} / {current.variant.size.name}
          </p>
          <p>SKU {current.variant.sku}</p>
        </div>
      </div>
      {!detail && !error && <p role="status">Loading stock…</p>}
      {error && (
        <div role="alert" id="inventory-adjustment-error">
          {error}{' '}
          {!detail && (
            <button onClick={() => setReload((n) => n + 1)}>Retry</button>
          )}
        </div>
      )}
      {success && <p role="status">{success}</p>}
      {detail && (
        <>
          <p className={styles.current}>
            Current stock <strong>{detail.data.quantity} units</strong>
          </p>
          {review && (
            <p>
              Current stock is {detail.data.quantity}.{' '}
              <button onClick={() => setReview(false)}>
                I reviewed the updated stock
              </button>
            </p>
          )}
          <form onSubmit={submit}>
            <fieldset disabled={busy || !!intent}>
              <label>
                Adjustment type
                <select
                  value={direction}
                  onChange={(e) => setDirection(e.target.value)}
                >
                  <option value="add">Add stock</option>
                  <option value="remove">Remove stock</option>
                </select>
              </label>
              <label>
                Quantity
                <input
                  ref={first}
                  type="number"
                  min="1"
                  step="1"
                  aria-describedby={
                    error ? 'inventory-adjustment-error' : undefined
                  }
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  required
                />
              </label>
              <p className={styles.current}>
                New stock{' '}
                <strong>
                  {Number.isFinite(after) && quantity ? `${after} units` : '—'}
                </strong>
              </p>
              <label>
                Reason
                <input
                  value={reason}
                  maxLength={100}
                  aria-describedby={
                    error ? 'inventory-adjustment-error' : undefined
                  }
                  onChange={(e) => setReason(e.target.value)}
                  required
                />
              </label>
              <label>
                Notes (optional)
                <textarea
                  value={notes}
                  maxLength={500}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </label>
            </fieldset>
            {intent && (
              <p>
                Pending adjustment: {intent.adjustment > 0 ? '+' : ''}
                {intent.adjustment} units, {intent.reason}. Retry sends the
                original request.
              </p>
            )}
            <button className={styles.primary} disabled={busy || review}>
              {busy
                ? 'Saving…'
                : intent
                  ? 'Retry adjustment'
                  : 'Save adjustment'}
            </button>
            <button type="button" onClick={close} disabled={busy}>
              Cancel
            </button>
          </form>
          <h3>Movement history</h3>
          {detail.movements.length === 0 ? (
            <p>No movements yet.</p>
          ) : (
            <ol className={styles.history}>
              {detail.movements.map((m) => (
                <li key={m.id}>
                  <strong>
                    {m.reason === 'OPENING_BALANCE'
                      ? 'Opening balance'
                      : m.reason === 'CHECKOUT'
                        ? 'Checkout deduction'
                        : m.reason}
                  </strong>
                  <div>
                    {m.quantityBefore} → {m.adjustment > 0 ? '+' : ''}
                    {m.adjustment} → {m.quantityAfter}
                  </div>
                  <small>
                    {m.actorKind}
                    {m.actorId ? ` · ${m.actorId}` : ''}
                    {m.reference ? ` · ${m.reference}` : ''} ·{' '}
                    {new Date(m.createdAt).toLocaleString('en-PH', {
                      timeZone: 'Asia/Manila',
                    })}
                    {m.resultingVersion === null
                      ? ' · version unknown'
                      : ` · version ${m.resultingVersion}`}
                  </small>
                </li>
              ))}
            </ol>
          )}
          <div className={styles.pages}>
            <button disabled={page <= 1} onClick={() => setPage((n) => n - 1)}>
              Previous
            </button>
            <span>
              Page {page} of {Math.max(detail.pagination.totalPages, 1)}
            </span>
            <button
              disabled={page >= detail.pagination.totalPages}
              onClick={() => setPage((n) => n + 1)}
            >
              Next
            </button>
          </div>
        </>
      )}
    </aside>
  )
}

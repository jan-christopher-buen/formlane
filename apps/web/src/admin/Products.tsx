import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { z } from 'zod'
import { RequestError, useAuth } from '../auth/AuthProvider'
import { ResponsiveImage } from '../components/ResponsiveImage'
import { money } from './SalesChart'
import styles from './Products.module.css'

const option = z.object({ id: z.string(), name: z.string() })
const metadata = z.object({
  data: z.object({
    categories: z.array(option),
    productTypes: z.array(option),
    colors: z.array(option).default([]),
    sizes: z.array(option).default([]),
  }),
})
const image = z.object({
  id: z.string().optional(),
  path: z.string(),
  alt: z.string(),
  colorId: z.string().nullable().optional(),
})
const status = z.enum(['ACTIVE', 'DRAFT', 'ARCHIVED'])
const product = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  description: z.string(),
  materials: z.string(),
  careInstructions: z.string(),
  price: z.number().int().positive(),
  version: z.number().int().positive(),
  status,
  category: option.extend({ active: z.boolean() }),
  productType: option,
  images: z.array(image),
  variants: z.array(
    z.object({
      id: z.string(),
      version: z.number().int().optional(),
      colorId: z.string().optional(),
      sizeId: z.string().optional(),
      active: z.boolean(),
      sku: z.string(),
      color: option,
      size: z.object({ name: z.string() }),
      inventory: z.object({ quantity: z.number().int() }).nullable().optional(),
    }),
  ),
})
const listing = z.object({
  data: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      slug: z.string(),
      price: z.number().int(),
      version: z.number().int(),
      status,
      category: option,
      images: z.array(image),
      _count: z.object({ variants: z.number().int().nonnegative() }),
    }),
  ),
  pagination: z.object({
    page: z.number().int(),
    totalPages: z.number().int(),
    total: z.number().int(),
  }),
})
type Product = z.infer<typeof product>
type Metadata = z.infer<typeof metadata>['data']
type Load<T> =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'forbidden' }
  | { kind: 'ready'; data: T }

function useData<T>(
  path: string | null,
  schema: z.ZodType<T>,
  retry: number,
): Load<T> {
  const auth = useAuth(),
    id = auth.customer!.id
  const [stored, setStored] = useState<{ path: string | null; state: Load<T> }>(
    { path, state: { kind: 'loading' } },
  )
  useEffect(() => {
    if (!path) return
    const setState = (state: Load<T>) => setStored({ path, state })
    const controller = new AbortController()
    setState({ kind: 'loading' })
    void Promise.resolve()
      .then(() =>
        controller.signal.aborted
          ? null
          : auth.authenticatedFetch(
              path,
              {
                signal: controller.signal,
                cache: 'no-store',
                headers: { 'X-Formlane-Account': id },
              },
              id,
            ),
      )
      .then(async (response) => {
        if (!response) return
        if (response.status === 403) {
          if (!controller.signal.aborted) setState({ kind: 'forbidden' })
          return
        }
        if (!response.ok) throw new Error('Request failed')
        const data = schema.parse(await response.json())
        if (!controller.signal.aborted) setState({ kind: 'ready', data })
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ kind: 'error' })
      })
    return () => controller.abort()
  }, [path, retry, id, schema, auth.authenticatedFetch])
  return stored.path === path ? stored.state : { kind: 'loading' }
}
function State({ state, retry }: { state: Load<unknown>; retry: () => void }) {
  if (state.kind === 'loading') return <p role="status">Loading products…</p>
  if (state.kind === 'forbidden')
    return (
      <div role="alert">
        <h1>Access denied</h1>
        <p>Administrator access is required.</p>
      </div>
    )
  return (
    <div role="alert">
      <h1>Unable to load products</h1>
      <p>Please try again.</p>
      <button onClick={retry}>Retry</button>
    </div>
  )
}
export function Products() {
  const path = location.pathname
  const match = /^\/admin\/products\/([^/]+)\/edit$/.exec(path)
  return match || path === '/admin/products/new' ? (
    <Editor key={path} id={match?.[1]} />
  ) : (
    <ProductList />
  )
}
function ProductList() {
  const [query, setQuery] = useState(location.search)
  const [retry, setRetry] = useState(0)
  const [metaRetry, setMetaRetry] = useState(0)
  const params = new URLSearchParams(query)
  const [search, setSearch] = useState(params.get('q') ?? '')
  const data = useData(`/api/auth/admin/products${query}`, listing, retry)
  const meta = useData('/api/auth/admin/product-metadata', metadata, metaRetry)
  const update = (changes: Record<string, string>) => {
    const next = new URLSearchParams(location.search)
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    const search = next.toString(),
      url = `/admin/products${search ? `?${search}` : ''}`
    if (url !== location.pathname + location.search) {
      history.pushState(null, '', url)
      setQuery(location.search)
    }
  }
  useEffect(() => {
    const pop = () => {
      setQuery(location.search)
      setSearch(new URLSearchParams(location.search).get('q') ?? '')
    }
    addEventListener('popstate', pop)
    return () => removeEventListener('popstate', pop)
  }, [])
  useEffect(() => {
    const timeout = setTimeout(() => {
      if (search !== (new URLSearchParams(location.search).get('q') ?? ''))
        update({ q: search.trim(), page: '' })
    }, 350)
    return () => clearTimeout(timeout)
  }, [search])
  useEffect(() => {
    if (data.kind !== 'ready') return
    const last = Math.max(1, data.data.pagination.totalPages)
    if (data.data.pagination.page > last) {
      const next = new URLSearchParams(location.search)
      if (last === 1) next.delete('page')
      else next.set('page', String(last))
      const suffix = next.toString()
      history.replaceState(
        history.state,
        '',
        `/admin/products${suffix ? `?${suffix}` : ''}`,
      )
      setQuery(location.search)
    }
  }, [data])
  if (meta.kind !== 'ready')
    return <State state={meta} retry={() => setMetaRetry((n) => n + 1)} />
  const editorHref = (id?: string) =>
    `/admin/products/${id ? `${encodeURIComponent(id)}/edit` : 'new'}?returnTo=${encodeURIComponent('/admin/products' + query)}`
  return (
    <section>
      <div className={styles.heading}>
        <div>
          <h1>Products</h1>
        </div>
        <a className={styles.primary} href={editorHref()}>
          + Add product
        </a>
      </div>
      <nav className={styles.tabs} aria-label="Product status">
        {[
          ['All products', ''],
          ['Active', 'ACTIVE'],
          ['Draft', 'DRAFT'],
          ['Archived', 'ARCHIVED'],
        ].map(([label, value = '']) => (
          <button
            key={label}
            aria-current={
              (params.get('status') ?? '') === value ? 'page' : undefined
            }
            onClick={() => update({ status: value, page: '' })}
          >
            {label}
          </button>
        ))}
      </nav>
      <div className={styles.filters}>
        <label>
          Search products
          <input
            value={search}
            maxLength={100}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search products"
          />
        </label>
        <label>
          Category
          <select
            value={params.get('category') ?? ''}
            onChange={(e) => update({ category: e.target.value, page: '' })}
          >
            <option value="">All categories</option>
            {meta.data.data.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Sort by
          <select
            value={params.get('sort') ?? 'newest'}
            onChange={(e) => update({ sort: e.target.value, page: '' })}
          >
            <option value="newest">Newest</option>
            <option value="name_asc">Name</option>
            <option value="price_asc">Price: low to high</option>
            <option value="price_desc">Price: high to low</option>
          </select>
        </label>
      </div>
      {data.kind !== 'ready' ? (
        <State state={data} retry={() => setRetry((n) => n + 1)} />
      ) : data.data.data.length ? (
        <div className={styles.productList}>
          <div className={styles.listHeader}>
            <strong>Product</strong>
            <strong>Category</strong>
            <strong>Variants</strong>
            <strong>Price</strong>
            <strong>Status</strong>
          </div>
          {data.data.data.map((item) => (
            <article className={styles.productRow} key={item.id}>
              <div className={styles.thumb}>
                {item.images[0] && (
                  <ResponsiveImage
                    path={item.images[0].path}
                    alt={item.images[0].alt}
                    fallback={
                      <span className={styles.imageFallback}>
                        Image unavailable
                      </span>
                    }
                  />
                )}
              </div>
              <div className={styles.productName}>
                <a href={editorHref(item.id)}>{item.name}</a>
              </div>
              <span className={styles.category}>{item.category.name}</span>
              <span className={styles.variantCount}>
                {item._count.variants}
                <span className={styles.mobileVariantLabel}>
                  {' '}
                  {item._count.variants === 1 ? 'variant' : 'variants'}
                </span>
              </span>
              <span className={styles.price}>{money(item.price)}</span>
              <span className={styles.badge}>{item.status.toLowerCase()}</span>
              <ProductActions
                item={item}
                editHref={editorHref(item.id)}
                refresh={() => setRetry((n) => n + 1)}
              />
            </article>
          ))}
        </div>
      ) : (
        <p>No products match these filters.</p>
      )}
      {data.kind === 'ready' && (
        <div className={styles.pagination}>
          <button
            disabled={data.data.pagination.page <= 1}
            onClick={() =>
              update({ page: String(data.data.pagination.page - 1) })
            }
          >
            Previous
          </button>
          <span>
            Page {data.data.pagination.page} of{' '}
            {Math.max(1, data.data.pagination.totalPages)}
          </span>
          <button
            disabled={
              data.data.pagination.page >= data.data.pagination.totalPages
            }
            onClick={() =>
              update({ page: String(data.data.pagination.page + 1) })
            }
          >
            Next
          </button>
        </div>
      )}
    </section>
  )
}
function ProductActions({
  item,
  refresh,
  editHref,
}: {
  item: z.infer<typeof listing>['data'][number]
  editHref: string
  refresh: () => void
}) {
  const auth = useAuth(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const menuId = useId()
  const run = async () => {
    const action = item.status === 'ARCHIVED' ? 'restore' : 'archive'
    if (
      busy ||
      (action === 'archive' &&
        !confirm(
          'Archive this product? It will no longer be available in the store.',
        ))
    )
      return
    setBusy(true)
    setError('')
    try {
      z.object({ data: product }).parse(
        await auth.request(
          `/admin/products/${item.id}/${action}`,
          { version: item.version },
          'POST',
          auth.customer!.id,
        ),
      )
      refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update product.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div
      className={styles.menu}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          setOpen(false)
          trigger.current?.focus()
        }
      }}
    >
      <button
        ref={trigger}
        type="button"
        className={styles.menuTrigger}
        aria-label={`Actions for ${item.name}`}
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen(!open)}
      >
        <svg aria-hidden="true" width="22" height="6" viewBox="0 0 22 6">
          <circle cx="3" cy="3" r="2" />
          <circle cx="11" cy="3" r="2" />
          <circle cx="19" cy="3" r="2" />
        </svg>
      </button>
      {open && (
        <div id={menuId}>
          <a href={editHref}>Edit</a>
          {item.status === 'ACTIVE' && (
            <a href={`/products/${item.slug}`}>View product</a>
          )}
          <button type="button" disabled={busy} onClick={() => void run()}>
            {item.status === 'ARCHIVED' ? 'Restore to draft' : 'Archive'}
          </button>
          {error && <p role="alert">{error}</p>}
        </div>
      )}
    </div>
  )
}
const initial = {
  name: '',
  description: '',
  materials: '',
  careInstructions: '',
  price: '',
  categoryId: '',
  productTypeId: '',
}
type Fields = typeof initial
function toFields(p: Product): Fields {
  return {
    name: p.name,
    description: p.description,
    materials: p.materials,
    careInstructions: p.careInstructions,
    price: `${Math.floor(p.price / 100)}.${String(p.price % 100).padStart(2, '0')}`,
    categoryId: p.category.id,
    productTypeId: p.productType.id,
  }
}
function cents(value: string) {
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(value)) return null
  const [whole, fraction = ''] = value.split('.')
  const result = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  return result > 0 && result <= 2147483647 ? result : null
}
function Editor({ id }: { id?: string }) {
  const [retry, setRetry] = useState(0)
  const meta = useData('/api/auth/admin/product-metadata', metadata, retry)
  const detail = useData(
    id ? `/api/auth/admin/products/${encodeURIComponent(id)}` : null,
    detailSchema,
    retry,
  )
  if (meta.kind !== 'ready')
    return <State state={meta} retry={() => setRetry((n) => n + 1)} />
  if (id && detail.kind !== 'ready')
    return <State state={detail} retry={() => setRetry((n) => n + 1)} />
  return (
    <EditorForm
      key={id ?? 'new'}
      initialProduct={
        id && detail.kind === 'ready' ? detail.data.data : undefined
      }
      metadata={meta.data.data}
    />
  )
}
const detailSchema = z.object({ data: product })
function EditorForm({
  initialProduct,
  metadata: meta,
}: {
  initialProduct?: Product
  metadata: Metadata
}) {
  const auth = useAuth(),
    accountId = auth.customer!.id
  const [saved, setSaved] = useState(initialProduct),
    [fields, setFields] = useState<Fields>(() =>
      initialProduct ? toFields(initialProduct) : initial,
    )
  const baseline = useRef(
      JSON.stringify(initialProduct ? toFields(initialProduct) : initial),
    ),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [errors, setErrors] = useState<Partial<Record<keyof Fields, string>>>({})
  const pending = useRef(false)
  const mutationFocus = useRef<HTMLElement | null>(null)
  const [notice, setNotice] = useState('')
  const [needsRefresh, setNeedsRefresh] = useState(false)
  const [variantDirty, setVariantDirty] = useState(false)
  const returnToParam = new URLSearchParams(location.search).get('returnTo')
  const returnTo =
    returnToParam && /^\/admin\/products(?:\?[^#]*)?$/.test(returnToParam)
      ? returnToParam
      : '/admin/products'
  const dirty = JSON.stringify(fields) !== baseline.current
  useEffect(() => {
    if (busy || !mutationFocus.current) return
    const previous = mutationFocus.current
    mutationFocus.current = null
    if (
      document.activeElement !== document.body &&
      !(document.activeElement === previous && previous.matches(':disabled'))
    )
      return
    if (previous.isConnected && !previous.matches(':disabled')) {
      previous.focus()
      return
    }
    const image = previous.closest<HTMLElement>(`.${styles.imageItem}`)
    if (image?.isConnected) image.focus()
    else
      document
        .querySelector<HTMLInputElement>('#product-editor input[type="file"]')
        ?.focus()
  }, [busy])
  useEffect(() => {
    if (!dirty && !variantDirty) return
    const unload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
    }
    const click = (event: MouseEvent) => {
      const signOut = (event.target as Element).closest(
        'button[aria-label="Sign out"]',
      )
      if (signOut && !confirm('Discard unsaved changes?')) {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    window.addEventListener('beforeunload', unload)
    document.addEventListener('click', click, true)
    return () => {
      window.removeEventListener('beforeunload', unload)
      document.removeEventListener('click', click, true)
    }
  }, [dirty, variantDirty])
  const set = (key: keyof Fields, value: string) => {
    setFields((old) => ({ ...old, [key]: value }))
    setErrors((old) => ({ ...old, [key]: undefined }))
  }
  const manageImages = async (
    body: FormData | object,
    method: 'POST' | 'PUT',
  ) => {
    if (!saved || pending.current || needsRefresh) return false
    if (variantDirty) {
      setError('Save or discard the variant changes before managing images.')
      return false
    }
    mutationFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    pending.current = true
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const csrfResponse = await auth.authenticatedFetch(
        '/api/auth/csrf',
        { cache: 'no-store', headers: { 'X-Formlane-Account': accountId } },
        accountId,
        true,
      )
      if (!csrfResponse.ok) throw new Error('Could not verify the request.')
      const { csrfToken } = z
        .object({ csrfToken: z.string() })
        .parse(await csrfResponse.json())
      const response = await auth.authenticatedFetch(
        `/api/auth/admin/products/${encodeURIComponent(saved.id)}/images`,
        {
          method,
          cache: 'no-store',
          headers: {
            'X-CSRF-Token': csrfToken,
            'X-Formlane-Account': accountId,
            ...(body instanceof FormData
              ? {}
              : { 'Content-Type': 'application/json' }),
          },
          body: body instanceof FormData ? body : JSON.stringify(body),
        },
        accountId,
        true,
      )
      const result: unknown = await response.json()
      if (!response.ok) {
        const message = z.object({ error: z.string() }).safeParse(result)
        throw new Error(
          response.status === 409
            ? 'Product changed or image limit reached. Reload before retrying; preserve your unsaved fields.'
            : message.success
              ? message.data.error
              : 'Image update failed.',
        )
      }
      setSaved(z.object({ data: product }).parse(result).data)
      setNotice('Images updated.')
      return true
    } catch (e) {
      setNeedsRefresh(true)
      setError(
        e instanceof Error
          ? e.message
          : 'Image update failed. Reload to check the result before retrying.',
      )
      return false
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  const manageVariant = async (variantId: string | null, body: object) => {
    if (!saved || pending.current || needsRefresh) return false
    mutationFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    pending.current = true
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await auth.request(
        `/admin/products/${encodeURIComponent(saved.id)}/variants${variantId ? `/${encodeURIComponent(variantId)}` : ''}`,
        body,
        variantId ? 'PATCH' : 'POST',
        accountId,
        true,
      )
      const response = await auth.authenticatedFetch(
        `/api/auth/admin/products/${encodeURIComponent(saved.id)}`,
        { cache: 'no-store', headers: { 'X-Formlane-Account': accountId } },
        accountId,
        true,
      )
      if (!response.ok) throw new Error('Could not refresh the product.')
      const latest = detailSchema.parse(await response.json()).data
      if (JSON.stringify(toFields(latest)) !== JSON.stringify(toFields(saved)))
        throw new Error(
          'Product details changed elsewhere. Copy your unsaved changes and reload.',
        )
      setSaved(latest)
      setNotice('Variant updated.')
      return true
    } catch (e) {
      setNeedsRefresh(true)
      setError(
        e instanceof Error
          ? `${e.message} Reload to check the latest product before retrying.`
          : 'Could not update variant. Reload before retrying.',
      )
      return false
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  const refreshProduct = async () => {
    if (!saved || pending.current) return
    pending.current = true
    setBusy(true)
    try {
      const response = await auth.authenticatedFetch(
        `/api/auth/admin/products/${encodeURIComponent(saved.id)}`,
        { cache: 'no-store', headers: { 'X-Formlane-Account': accountId } },
        accountId,
        true,
      )
      if (!response.ok) throw new Error('Unable to refresh product. Try again.')
      const latest = detailSchema.parse(await response.json()).data
      if (
        dirty &&
        JSON.stringify(toFields(latest)) !== JSON.stringify(toFields(saved))
      )
        throw new Error(
          'Product details changed elsewhere. Copy your unsaved changes before reloading this page.',
        )
      setSaved(latest)
      if (!dirty) {
        const fresh = toFields(latest)
        setFields(fresh)
        baseline.current = JSON.stringify(fresh)
      }
      setNeedsRefresh(false)
      setError('')
      setNotice(
        'Product refreshed. Review the latest images and variants before retrying.',
      )
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'Unable to refresh product. Try again.',
      )
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  const save = async (event: FormEvent) => {
    event.preventDefault()
    if (pending.current || needsRefresh) return
    if (variantDirty) {
      setError('Save or discard the variant changes before saving the product.')
      return
    }
    const next: typeof errors = {}
    const price = cents(fields.price)
    if (!fields.name.trim()) next.name = 'Enter a product name.'
    if (!price)
      next.price =
        'Enter a valid PHP price greater than zero, with at most two decimal places.'
    if (!fields.categoryId) next.categoryId = 'Choose a category.'
    if (!fields.productTypeId) next.productTypeId = 'Choose a product type.'
    setErrors(next)
    if (Object.keys(next).length || !price) return
    pending.current = true
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = z
        .object({ data: product })
        .parse(
          await auth.request(
            saved ? `/admin/products/${saved.id}` : '/admin/products',
            { ...fields, price, ...(saved ? { version: saved.version } : {}) },
            saved ? 'PATCH' : 'POST',
            accountId,
            true,
          ),
        )
      setSaved(result.data)
      const fresh = toFields(result.data)
      setFields(fresh)
      baseline.current = JSON.stringify(fresh)
      setNotice(saved ? 'Changes saved.' : 'Draft created.')
      if (!saved)
        history.replaceState(
          null,
          '',
          `/admin/products/${encodeURIComponent(result.data.id)}/edit${location.search}`,
        )
    } catch (e) {
      setError(
        e instanceof RequestError && e.status === 409
          ? 'This product changed elsewhere. Your edits are preserved. Copy them before reloading the latest version.'
          : e instanceof Error
            ? e.message
            : 'Could not save product. Try again.',
      )
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  const action = async (operation: 'publish' | 'archive' | 'restore') => {
    if (!saved || pending.current || needsRefresh) return
    if (variantDirty) {
      setError(
        'Save or discard the variant changes before changing product status.',
      )
      return
    }
    if (dirty) {
      setError('Save your changes before changing product status.')
      return
    }
    if (
      operation === 'archive' &&
      !confirm(
        'Archive this product? It will no longer be available in the store.',
      )
    )
      return
    pending.current = true
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = z
        .object({ data: product })
        .parse(
          await auth.request(
            `/admin/products/${saved.id}/${operation}`,
            { version: saved.version },
            'POST',
            accountId,
            true,
          ),
        )
      setSaved(result.data)
      setNotice(
        operation === 'publish'
          ? 'Product published.'
          : operation === 'archive'
            ? 'Product archived.'
            : 'Product restored to draft.',
      )
    } catch (e) {
      setError(
        e instanceof RequestError && e.status === 409
          ? 'This product changed elsewhere. Reload to see the latest version.'
          : e instanceof Error
            ? e.message
            : 'Could not update product.',
      )
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  const missing = saved
    ? [
        !saved.description.trim() && 'description',
        !saved.materials.trim() && 'materials',
        !saved.careInstructions.trim() && 'care instructions',
        !saved.category.active && 'active category',
        !saved.images.length && 'primary image',
        !saved.variants.some((v) => v.active) && 'active variant',
      ].filter(Boolean)
    : []
  return (
    <section>
      <div className={styles.heading}>
        <div>
          <a href={returnTo}>← Products</a>
          <h1>{saved ? 'Edit product' : 'Add product'}</h1>
        </div>
        <div className={styles.headingActions}>
          {saved?.status === 'ACTIVE' && (
            <a
              href={`/products/${saved.slug}`}
              target="_blank"
              rel="noreferrer"
            >
              View product ↗
            </a>
          )}
          <button
            className={styles.primary}
            disabled={busy || needsRefresh}
            type="submit"
            form="product-editor"
          >
            {busy ? 'Saving…' : saved ? 'Save changes' : 'Create draft'}
          </button>
        </div>
      </div>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {needsRefresh && (
        <button
          type="button"
          disabled={busy}
          onClick={() => void refreshProduct()}
        >
          Refresh product
        </button>
      )}
      {notice && <p role="status">{notice}</p>}
      <form id="product-editor" onSubmit={save} noValidate>
        <fieldset disabled={busy} className={styles.formFields}>
          <div className={styles.editor}>
            <div className={styles.column}>
              <section className={styles.panel}>
                <h2>Product details</h2>
                <Field
                  label="Product name"
                  value={fields.name}
                  error={errors.name}
                  maxLength={120}
                  onChange={(v) => set('name', v)}
                />
                <Field
                  label="Description"
                  value={fields.description}
                  maxLength={5000}
                  multiline
                  onChange={(v) => set('description', v)}
                />
                <Field
                  label="Materials"
                  value={fields.materials}
                  maxLength={2000}
                  multiline
                  onChange={(v) => set('materials', v)}
                />
                <Field
                  label="Care instructions"
                  value={fields.careInstructions}
                  maxLength={2000}
                  multiline
                  onChange={(v) => set('careInstructions', v)}
                />
              </section>
              <section className={styles.panel}>
                <h2>Product images</h2>
                {saved ? (
                  <ImageManager product={saved} onChange={manageImages} />
                ) : (
                  <p>Save the draft to manage images.</p>
                )}
              </section>
              <section className={styles.panel}>
                <h2>Variants</h2>
                {saved ? (
                  <VariantManager
                    product={saved}
                    options={meta}
                    onChange={manageVariant}
                    onDirtyChange={setVariantDirty}
                  />
                ) : (
                  <p>Save the draft to manage variants.</p>
                )}
              </section>
            </div>
            <div className={styles.column}>
              <section className={styles.panel}>
                <h2>Organization</h2>
                <label>
                  Category
                  <select
                    aria-label="Category"
                    value={fields.categoryId}
                    onChange={(e) => set('categoryId', e.target.value)}
                    aria-invalid={!!errors.categoryId}
                  >
                    <option value="">Select category</option>
                    {meta.categories.map((c) => (
                      <option value={c.id} key={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  {errors.categoryId && (
                    <span className={styles.error}>{errors.categoryId}</span>
                  )}
                </label>
                <label>
                  Product type
                  <select
                    aria-label="Product type"
                    value={fields.productTypeId}
                    onChange={(e) => set('productTypeId', e.target.value)}
                    aria-invalid={!!errors.productTypeId}
                  >
                    <option value="">Select product type</option>
                    {meta.productTypes.map((c) => (
                      <option value={c.id} key={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  {errors.productTypeId && (
                    <span className={styles.error}>{errors.productTypeId}</span>
                  )}
                </label>
              </section>
              <section className={styles.panel}>
                <h2>Pricing</h2>
                <Field
                  label="Price (PHP)"
                  value={fields.price}
                  error={errors.price}
                  onChange={(v) => set('price', v)}
                />
              </section>
              {saved && (
                <section className={styles.panel}>
                  <label>
                    Product URL
                    <input readOnly value={saved.slug} />
                  </label>
                </section>
              )}
              <section className={styles.panel}>
                <h2>Status</h2>
                <p>{saved ? saved.status.toLowerCase() : 'New draft'}</p>
                {saved?.status === 'DRAFT' && missing.length > 0 && (
                  <p>Before publishing, add: {missing.join(', ')}.</p>
                )}
                {saved?.status === 'DRAFT' && (
                  <button
                    type="button"
                    disabled={busy || missing.length > 0}
                    onClick={() => void action('publish')}
                  >
                    Publish
                  </button>
                )}
                {saved?.status === 'ARCHIVED' ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void action('restore')}
                  >
                    Restore to draft
                  </button>
                ) : (
                  saved && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void action('archive')}
                    >
                      Archive product
                    </button>
                  )
                )}
              </section>
            </div>
          </div>
        </fieldset>
      </form>
    </section>
  )
}
function Field({
  label,
  value,
  onChange,
  error,
  multiline,
  maxLength,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  error?: string
  multiline?: boolean
  maxLength?: number
}) {
  return (
    <label>
      {label}
      {multiline ? (
        <textarea
          aria-label={label}
          value={value}
          maxLength={maxLength}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input
          aria-label={label}
          value={value}
          maxLength={maxLength}
          aria-invalid={!!error}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      {error && <span className={styles.error}>{error}</span>}
    </label>
  )
}

function ImageManager({
  product: current,
  onChange,
}: {
  product: Product
  onChange: (
    body: FormData | object,
    method: 'POST' | 'PUT',
  ) => Promise<boolean>
}) {
  const [file, setFile] = useState<File | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const [alt, setAlt] = useState('')
  const [colorId, setColorId] = useState('')
  const [replacement, setReplacement] = useState('')
  const [validation, setValidation] = useState('')
  const altVersions = useRef<Record<string, number>>({})
  const colors = Array.from(
    new Map(current.variants.map((v) => [v.color.id, v.color])).values(),
  )
  const images = current.images
  const update = (next: typeof images, version = current.version) => {
    if (next.some((i) => !i.id || !i.alt.trim())) {
      setValidation('Every image needs alt text.')
      return
    }
    setValidation('')
    return onChange(
      {
        version,
        images: next.map((i) => ({
          id: i.id,
          alt: i.alt,
          colorId: i.colorId ?? null,
        })),
      },
      'PUT',
    )
  }
  const upload = () => {
    if (!file || !alt.trim()) {
      setValidation('Choose an image and enter alt text.')
      return
    }
    if (
      !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ||
      file.size > 10 * 1024 * 1024
    ) {
      setValidation('Choose a JPEG, PNG or WebP image up to 10 MB.')
      return
    }
    if (!replacement && images.length >= 20) {
      setValidation('A product can have at most 20 images.')
      return
    }
    const data = new FormData()
    data.append('version', String(current.version))
    data.append(
      'metadata',
      JSON.stringify([
        {
          alt: alt.trim(),
          colorId: colorId || null,
          ...(replacement ? { replaceId: replacement } : {}),
        },
      ]),
    )
    data.append('images', file)
    setValidation('')
    void onChange(data, 'POST').then((success) => {
      if (success) {
        setFile(null)
        setAlt('')
        setColorId('')
        setReplacement('')
        if (fileInput.current) fileInput.current.value = ''
      }
    })
  }
  return (
    <div className={styles.imageManager}>
      {images.length ? (
        images.map((item, index) => (
          <div
            className={styles.imageItem}
            key={item.id ?? item.path}
            tabIndex={-1}
          >
            <ResponsiveImage
              path={item.path}
              alt={item.alt}
              fallback={
                <span className={styles.imageFallback}>Image unavailable</span>
              }
            />
            <strong>
              {index === 0 ? 'Primary image' : `Image ${index + 1}`}
            </strong>
            <label>
              Alt text
              <input
                defaultValue={item.alt}
                onChange={() => {
                  if (item.id && altVersions.current[item.id] === undefined)
                    altVersions.current[item.id] = current.version
                }}
                onBlur={(e) => {
                  if (e.target.value !== item.alt) {
                    const id = item.id
                    void update(
                      images.map((i, n) =>
                        n === index ? { ...i, alt: e.target.value } : i,
                      ),
                      (id && altVersions.current[id]) || current.version,
                    )?.then((success) => {
                      if (success && id) delete altVersions.current[id]
                    })
                  } else if (item.id) delete altVersions.current[item.id]
                }}
              />
            </label>
            <label>
              Image color
              <select
                value={item.colorId ?? ''}
                onChange={(e) =>
                  update(
                    images.map((i, n) =>
                      n === index
                        ? { ...i, colorId: e.target.value || null }
                        : i,
                    ),
                  )
                }
              >
                <option value="">All colors</option>
                {colors.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            <div className={styles.imageControls}>
              <button
                type="button"
                disabled={index === 0}
                onClick={() =>
                  update([item, ...images.filter((_, n) => n !== index)])
                }
              >
                Make primary
              </button>
              <button
                type="button"
                disabled={index === 0}
                onClick={() => {
                  const next = [...images]
                  ;[next[index - 1], next[index]] = [
                    next[index]!,
                    next[index - 1]!,
                  ]
                  update(next)
                }}
              >
                Move earlier
              </button>
              <button
                type="button"
                disabled={index === images.length - 1}
                onClick={() => {
                  const next = [...images]
                  ;[next[index], next[index + 1]] = [
                    next[index + 1]!,
                    next[index]!,
                  ]
                  update(next)
                }}
              >
                Move later
              </button>
              <button
                type="button"
                onClick={() => {
                  if (confirm('Remove this image?'))
                    update(images.filter((_, n) => n !== index))
                }}
              >
                Remove
              </button>
            </div>
          </div>
        ))
      ) : (
        <p>No product images yet.</p>
      )}
      <label>
        Image file
        <input
          type="file"
          ref={fileInput}
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => setFile(e.target.files?.[0] ?? null)}
        />
      </label>
      <label>
        New image alt text
        <input
          value={alt}
          maxLength={200}
          onChange={(e) => setAlt(e.target.value)}
        />
      </label>
      <label>
        New image color
        <select value={colorId} onChange={(e) => setColorId(e.target.value)}>
          <option value="">All colors</option>
          {colors.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Replace image
        <select
          value={replacement}
          onChange={(e) => setReplacement(e.target.value)}
        >
          <option value="">Add new image</option>
          {images.map((i, n) => (
            <option key={i.id} value={i.id}>
              Image {n + 1}: {i.alt}
            </option>
          ))}
        </select>
      </label>
      {validation && <p role="alert">{validation}</p>}
      <button type="button" onClick={upload}>
        Upload image
      </button>
    </div>
  )
}

function VariantManager({
  product: current,
  options,
  onChange,
  onDirtyChange,
}: {
  product: Product
  options: Metadata
  onChange: (id: string | null, body: object) => Promise<boolean>
  onDirtyChange: (dirty: boolean) => void
}) {
  const [editing, setEditing] = useState<string | null>(null),
    [sku, setSku] = useState(''),
    [color, setColor] = useState(''),
    [size, setSize] = useState(''),
    [active, setActive] = useState(true),
    [error, setError] = useState('')
  const [errorField, setErrorField] = useState<'sku' | 'color' | 'size' | null>(
    null,
  )
  const skuInput = useRef<HTMLInputElement>(null)
  const colorInput = useRef<HTMLSelectElement>(null)
  const sizeInput = useRef<HTMLSelectElement>(null)
  const origin = useRef<HTMLButtonElement | null>(null)
  const editBaseline = useRef(JSON.stringify(['', '', '', true]))
  const editVersions = useRef<{ product: number; variant: number } | null>(null)
  const localDirty =
    JSON.stringify([sku, color, size, active]) !== editBaseline.current
  useEffect(() => {
    onDirtyChange(localDirty)
  }, [localDirty, onDirtyChange])
  const reset = () => {
    editBaseline.current = JSON.stringify(['', '', '', true])
    editVersions.current = null
    setEditing(null)
    setSku('')
    setColor('')
    setSize('')
    setActive(true)
    setError('')
    setErrorField(null)
  }
  const cancel = () => {
    if (localDirty && !confirm('Discard unsaved variant changes?')) return
    reset()
    if (editing) origin.current?.focus()
    else skuInput.current?.focus()
  }
  const edit = (v: Product['variants'][number], button: HTMLButtonElement) => {
    if (localDirty && !confirm('Discard unsaved variant changes?')) return
    origin.current = button
    editBaseline.current = JSON.stringify([
      v.sku,
      v.colorId ?? v.color.id,
      v.sizeId ?? '',
      v.active,
    ])
    editVersions.current = { product: current.version, variant: v.version ?? 0 }
    setEditing(v.id)
    setSku(v.sku)
    setColor(v.colorId ?? v.color.id)
    setSize(v.sizeId ?? '')
    setActive(v.active)
    setError('')
    setErrorField(null)
    skuInput.current?.focus()
  }
  const submit = () => {
    const normalized = sku.trim().toUpperCase()
    if (!/^[A-Z0-9][A-Z0-9._-]{0,79}$/.test(normalized) || !color || !size) {
      setError('Enter a valid SKU and choose a color and size.')
      if (!/^[A-Z0-9][A-Z0-9._-]{0,79}$/.test(normalized)) {
        setErrorField('sku')
        skuInput.current?.focus()
      } else if (!color) {
        setErrorField('color')
        colorInput.current?.focus()
      } else {
        setErrorField('size')
        sizeInput.current?.focus()
      }
      return
    }
    if (
      current.variants.some(
        (v) => v.id !== editing && v.sku.trim().toUpperCase() === normalized,
      )
    ) {
      setError('This SKU is already used by this product.')
      setErrorField('sku')
      skuInput.current?.focus()
      return
    }
    if (
      current.variants.some(
        (v) => v.id !== editing && v.colorId === color && v.sizeId === size,
      )
    ) {
      setError('This color and size combination already exists.')
      setErrorField('color')
      colorInput.current?.focus()
      return
    }
    const selected = current.variants.find((v) => v.id === editing)
    if (editing && !selected?.version) {
      setError('Variant version is unavailable. Reload before editing.')
      return
    }
    setError('')
    setErrorField(null)
    void onChange(editing, {
      productVersion: editing ? editVersions.current?.product : current.version,
      ...(selected ? { version: editVersions.current?.variant } : {}),
      sku: normalized,
      colorId: color,
      sizeId: size,
      active,
    }).then((success) => {
      if (success) {
        reset()
        if (editing) requestAnimationFrame(() => origin.current?.focus())
      }
    })
  }
  return (
    <div
      className={styles.variantManager}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && (editing || localDirty)) {
          event.preventDefault()
          cancel()
        }
      }}
    >
      {current.variants.length ? (
        <ul>
          {current.variants.map((v) => (
            <li key={v.id}>
              {v.color.name} · {v.size.name} — {v.sku} ·{' '}
              {v.inventory
                ? `${v.inventory.quantity} in stock`
                : 'Stock unavailable'}{' '}
              · {v.active ? 'Active' : 'Inactive'}{' '}
              <button
                type="button"
                onClick={(event) => edit(v, event.currentTarget)}
                aria-label={`Edit variant ${v.sku}`}
              >
                Edit
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p>No variants yet.</p>
      )}
      <h3>{editing ? 'Edit variant' : 'Add variant'}</h3>
      <label>
        SKU
        <input
          ref={skuInput}
          value={sku}
          aria-invalid={errorField === 'sku'}
          aria-describedby={errorField === 'sku' ? 'variant-error' : undefined}
          maxLength={80}
          onChange={(e) => setSku(e.target.value)}
        />
      </label>
      <label>
        Color
        <select
          ref={colorInput}
          aria-label="Color"
          value={color}
          aria-invalid={errorField === 'color'}
          aria-describedby={
            errorField === 'color' ? 'variant-error' : undefined
          }
          onChange={(e) => setColor(e.target.value)}
        >
          <option value="">Select color</option>
          {options.colors.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Size
        <select
          ref={sizeInput}
          aria-label="Size"
          value={size}
          aria-invalid={errorField === 'size'}
          aria-describedby={errorField === 'size' ? 'variant-error' : undefined}
          onChange={(e) => setSize(e.target.value)}
        >
          <option value="">Select size</option>
          {options.sizes.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        <input
          type="checkbox"
          checked={active}
          onChange={(e) => setActive(e.target.checked)}
        />{' '}
        Active
      </label>
      <p>Stock is read-only. New variants start with zero stock.</p>
      {error && (
        <p id="variant-error" role="alert">
          {error}
        </p>
      )}
      <div className={styles.imageControls}>
        <button type="button" onClick={submit}>
          {editing ? 'Save variant' : 'Add variant'}
        </button>
        {(editing || localDirty) && (
          <button type="button" onClick={cancel}>
            Cancel
          </button>
        )}
      </div>
    </div>
  )
}

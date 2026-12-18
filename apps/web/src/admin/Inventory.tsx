import { useEffect, useRef, useState } from 'react'
import type { Item } from './inventoryContracts'
import { useInventoryData } from './useInventoryData'
import { InventoryRows } from './InventoryRows'
import { Adjustment } from './InventoryAdjustment'
import styles from './Inventory.module.css'

function params() {
  return new URLSearchParams(location.search)
}
export function Inventory() {
  const [query, setQuery] = useState(() => location.search),
    [search, setSearch] = useState(() => params().get('search') ?? '')
  const [retry, setRetry] = useState(0)
  const { data, categories, error, loading } = useInventoryData(query, retry)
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
              <InventoryRows
                items={data.data}
                disabled={selected !== null}
                onSelect={(item, button) => {
                  opener.current = button
                  restoreId.current = item.variant.id
                  setSelected(item)
                }}
              />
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

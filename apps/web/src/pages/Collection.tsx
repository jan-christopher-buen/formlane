import { useEffect, useState } from 'react'
import { filterQuery, catalogQuery, type Listing, type Filters } from '../api'
import { useResource } from '../hooks/useResource'
import { updateMetadata } from '../metadata'
import { ProductGrid } from '../components/ProductGrid'
import { Result } from '../components/Result'
import styles from '../App.module.css'

export function Collection({
  category,
  searching,
}: {
  category?: string
  searching?: boolean
}) {
  const [location, setLocation] = useState(() => window.location.search)
  const [formError, setFormError] = useState('')
  const [restore, setRestore] = useState(0)
  useEffect(() => {
    const sync = () => {
      setLocation(window.location.search)
      setRestore((n) => n + 1)
    }
    window.addEventListener('popstate', sync)
    window.addEventListener('pageshow', sync)
    return () => {
      window.removeEventListener('popstate', sync)
      window.removeEventListener('pageshow', sync)
    }
  }, [])
  const rawParams = new URLSearchParams(location)
  const params = catalogQuery(rawParams)
  const invalidSearch = searching && rawParams.has('q') && !params.has('q')
  const query = new URLSearchParams(params)
  if (category) query.set('category', category)
  const listing = useResource<Listing>(`/api/products?${query}`)
  const metadata = useResource<Filters>('/api/products/filters')
  const title = category
    ? category[0]!.toUpperCase() + category.slice(1)
    : searching
      ? 'Search results'
      : 'Shop all'
  useEffect(() => {
    updateMetadata(
      `${title} — Formlane`,
      `Explore ${title.toLowerCase()} from the Formlane collection.`,
    )
  }, [title])
  const page = Number(params.get('page') || 1)
  const pageUrl = (n: number) => {
    const next = new URLSearchParams(params)
    next.set('page', String(n))
    return `?${next}`
  }
  return (
    <section className={`${styles.section} ${styles.collection}`}>
      <p className={styles.eyebrow}>THE FORMLANE COLLECTION</p>
      <h1>{title}</h1>
      {searching && (
        <form action="/search" className={styles.collectionSearch}>
          <label htmlFor="search-results">Search products</label>
          <input
            id="search-results"
            name="q"
            defaultValue={params.get('q') || ''}
            required
            maxLength={100}
            pattern=".*\S.*"
            title="Enter a search term"
          />
          <button className={styles.button}>Search</button>
        </form>
      )}
      {invalidSearch && (
        <p role="alert">Enter a search term of 1 to 100 characters.</p>
      )}
      <form
        key={`${location}:${restore}`}
        className={styles.filters}
        method="get"
        onSubmit={(event) => {
          event.preventDefault()
          const next = filterQuery(new FormData(event.currentTarget))
          if (
            next.has('minPrice') &&
            next.has('maxPrice') &&
            Number(next.get('minPrice')) > Number(next.get('maxPrice'))
          ) {
            setFormError(
              'Minimum price must be less than or equal to maximum price.',
            )
            return
          }
          setFormError('')
          window.location.assign(`${window.location.pathname}?${next}`)
        }}
      >
        {params.get('q') && (
          <input type="hidden" name="q" value={params.get('q')!} />
        )}
        <Result state={metadata}>
          {(f) => (
            <>
              {!category && (
                <label>
                  Category
                  <select
                    name="category"
                    defaultValue={params.get('category') || ''}
                  >
                    <option value="">All categories</option>
                    {f.categories.map((x) => (
                      <option key={x.slug} value={x.slug}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label>
                Type
                <select name="type" defaultValue={params.get('type') || ''}>
                  <option value="">All types</option>
                  {f.types.map((x) => (
                    <option key={x.slug} value={x.slug}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Color
                <select name="color" defaultValue={params.get('color') || ''}>
                  <option value="">All colors</option>
                  {f.colors.map((x) => (
                    <option key={x.slug} value={x.slug}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Size
                <select name="size" defaultValue={params.get('size') || ''}>
                  <option value="">All sizes</option>
                  {f.sizes.map((x) => (
                    <option key={x.code} value={x.code}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
        </Result>
        <label>
          Min price (₱)
          <input
            type="number"
            min="0"
            max="21474836.47"
            step="0.01"
            name="minPrice"
            defaultValue={
              params.has('minPrice') ? Number(params.get('minPrice')) / 100 : ''
            }
          />
        </label>
        <label>
          Max price (₱)
          <input
            type="number"
            min="0"
            max="21474836.47"
            step="0.01"
            name="maxPrice"
            defaultValue={
              params.has('maxPrice') ? Number(params.get('maxPrice')) / 100 : ''
            }
          />
        </label>
        <label>
          Availability
          <select name="inStock" defaultValue={params.get('inStock') || ''}>
            <option value="">All items</option>
            <option value="true">In stock</option>
            <option value="false">Out of stock</option>
          </select>
        </label>
        <label>
          Sort by
          <select name="sort" defaultValue={params.get('sort') || 'newest'}>
            <option value="newest">Newest</option>
            <option value="price_asc">Price: low to high</option>
            <option value="price_desc">Price: high to low</option>
            <option value="name_asc">Name: A–Z</option>
          </select>
        </label>
        <button className={styles.filterButton}>Apply</button>
        <a
          className={styles.filterButton}
          href={`${window.location.pathname}${searching && params.get('q') ? `?q=${encodeURIComponent(params.get('q')!)}` : ''}`}
        >
          Reset filters
        </a>
        {formError && <p role="alert">{formError}</p>}
      </form>
      <Result state={listing}>
        {(data) => (
          <>
            <p className={styles.count} role="status">
              {data.pagination.total}{' '}
              {data.pagination.total === 1 ? 'piece' : 'pieces'}
            </p>
            {data.data.length ? (
              <ProductGrid products={data.data} />
            ) : (
              <p className={styles.message}>
                {page > 1 && page > data.pagination.totalPages
                  ? 'This page is beyond the available results. Use Previous or reset the filters.'
                  : 'No pieces found. Try a different search or filter.'}
              </p>
            )}
            <nav className={styles.pagination} aria-label="Pagination">
              {page > 1 && <a href={pageUrl(page - 1)}>← Previous</a>}
              {data.pagination.totalPages > 0 && (
                <span>
                  Page {page} of {data.pagination.totalPages}
                </span>
              )}
              {page < data.pagination.totalPages && (
                <a href={pageUrl(page + 1)}>Next →</a>
              )}
            </nav>
          </>
        )}
      </Result>
    </section>
  )
}

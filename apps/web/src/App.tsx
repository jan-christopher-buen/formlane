import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  get,
  filterQuery,
  price,
  type Detail,
  type Filters,
  type Listing,
  type Product,
} from './api'
import styles from './App.module.css'
import imageManifest from './image-manifest.json'

const productImages: Record<string, boolean> = imageManifest

type State<T> =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; data: T }
function useResource<T>(url: string): State<T> {
  const [state, setState] = useState<State<T>>({ status: 'loading' })
  useEffect(() => {
    const controller = new AbortController()
    setState({ status: 'loading' })
    get<T>(url, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setState({ status: 'ready', data })
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setState({
            status: 'error',
            message: error instanceof Error ? error.message : 'request-failed',
          })
      })
    return () => controller.abort()
  }, [url])
  return state
}
function Icon({
  name,
}: {
  name: 'search' | 'heart' | 'bag' | 'menu' | 'close'
}) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {name === 'search' ? (
        <>
          <circle cx="10.5" cy="10.5" r="7.5" />
          <path d="m16 16 5 5" />
        </>
      ) : name === 'heart' ? (
        <path d="M20.8 4.8a5.5 5.5 0 0 0-7.8 0L12 5.9l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.4a5.5 5.5 0 0 0 0-7.8Z" />
      ) : name === 'bag' ? (
        <>
          <path d="M4 8h16l1 13H3L4 8Z" />
          <path d="M8 9V6a4 4 0 0 1 8 0v3" />
        </>
      ) : name === 'menu' ? (
        <path d="M3 6h18M3 12h18M3 18h18" />
      ) : (
        <path d="M5 5l14 14M19 5 5 19" />
      )}
    </svg>
  )
}
function updateMetadata(title: string, description: string) {
  document.title = title
  document
    .querySelector('meta[name="description"]')
    ?.setAttribute('content', description)
}
function Header() {
  const [menu, setMenu] = useState(false)
  const [search, setSearch] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)
  const searchButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (search) searchButton.current?.focus()
        else if (menu) menuButton.current?.focus()
        setMenu(false)
        setSearch(false)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [menu, search])
  return (
    <>
      <a className={styles.skip} href="#main">
        Skip to content
      </a>
      <header className={styles.header}>
        <button
          className={`${styles.icon} ${styles.menuButton}`}
          ref={menuButton}
          aria-label={menu ? 'Close menu' : 'Open menu'}
          aria-expanded={menu}
          aria-controls="mobile-navigation"
          onClick={() => setMenu(!menu)}
        >
          <Icon name={menu ? 'close' : 'menu'} />
        </button>
        <a href="/" className={styles.logo}>
          FORMLANE
        </a>
        <nav
          className={`${styles.nav} ${menu ? styles.navOpen : ''}`}
          id="mobile-navigation"
          aria-label="Main navigation"
        >
          <a href="/collections/women">Women</a>
          <a href="/collections/men">Men</a>
          <a href="/collections/accessories">Accessories</a>
        </nav>
        <div className={styles.actions}>
          <button
            className={styles.icon}
            aria-label="Search"
            ref={searchButton}
            aria-expanded={search}
            aria-controls="search-form"
            onClick={() => setSearch(!search)}
          >
            <Icon name="search" />
          </button>
          <button
            className={styles.icon}
            aria-label="Wishlist coming soon"
            title="Wishlist coming soon"
            disabled
          >
            <Icon name="heart" />
          </button>
          <button
            className={styles.icon}
            aria-label="Shopping bag coming soon"
            title="Shopping bag coming soon"
            disabled
          >
            <Icon name="bag" />
          </button>
        </div>
      </header>
      {search && (
        <form className={styles.searchBar} id="search-form" action="/search">
          <label htmlFor="site-search">Search the collection</label>
          <input
            id="site-search"
            name="q"
            type="search"
            required
            maxLength={100}
            autoFocus
            placeholder="What are you looking for?"
          />
          <button type="submit">Search</button>
        </form>
      )}
    </>
  )
}
function Footer() {
  return (
    <footer className={styles.footer}>
      <a className={styles.logo} href="/">
        FORMLANE
      </a>
      <p>Everyday forms, made for living.</p>
      <nav aria-label="Footer navigation">
        <a href="/shop">Shop all</a>
        <a href="/collections/women">Women</a>
        <a href="/collections/men">Men</a>
        <a href="/collections/accessories">Accessories</a>
      </nav>
      <small>© {new Date().getFullYear()} Formlane</small>
    </footer>
  )
}
function Layout({ children }: { children: ReactNode }) {
  return (
    <>
      <Header />
      <main id="main">{children}</main>
      <Footer />
    </>
  )
}
function ProductCard({ product }: { product: Product }) {
  const [hovered, setHovered] = useState(false)
  const [imageFailed, setImageFailed] = useState(false)
  const base = `/images/products/${product.slug}`
  const hasLocalImages =
    Object.hasOwn(productImages, product.slug) &&
    product.image?.path === `${base}/main.webp`
  return (
    <article className={styles.card}>
      <a
        href={`/products/${product.slug}`}
        onMouseEnter={() => setHovered(true)}
        onFocus={() => setHovered(true)}
      >
        <div className={styles.cardImage}>
          {product.image && !imageFailed ? (
            <>
              <img
                src={product.image.path}
                srcSet={
                  hasLocalImages
                    ? `${base}/main-400.webp 400w, ${base}/main-800.webp 800w`
                    : undefined
                }
                sizes="(max-width: 700px) 50vw, 25vw"
                alt={product.image.alt}
                width="800"
                height="1000"
                loading="lazy"
                onError={() => setImageFailed(true)}
              />
              {hovered && hasLocalImages && productImages[product.slug] && (
                <img
                  className={styles.cardHover}
                  src={`${base}/model.webp`}
                  srcSet={`${base}/model-400.webp 400w, ${base}/model-800.webp 800w`}
                  sizes="(max-width: 700px) 50vw, 25vw"
                  alt=""
                  width="800"
                  height="1000"
                  loading="lazy"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none'
                  }}
                />
              )}
            </>
          ) : (
            <span>Image coming soon</span>
          )}
        </div>
        <div className={styles.cardText}>
          <span>{product.name}</span>
          <span>{price(product.price)}</span>
        </div>
      </a>
    </article>
  )
}
function ProductGrid({ products }: { products: Product[] }) {
  return (
    <div className={styles.grid}>
      {products.map((p) => (
        <ProductCard key={p.slug} product={p} />
      ))}
    </div>
  )
}
function Result<T>({
  state,
  children,
}: {
  state: State<T>
  children: (data: T) => ReactNode
}) {
  if (state.status === 'loading')
    return (
      <p className={styles.message} role="status">
        Loading the collection…
      </p>
    )
  if (state.status === 'error')
    return (
      <p className={styles.message} role="alert">
        We couldn’t load the collection. Please try again later.
      </p>
    )
  return children(state.data)
}
function Home() {
  const products = useResource<Listing>('/api/products?limit=4')
  useEffect(() => {
    updateMetadata(
      'Formlane — Everyday Forms',
      'Discover considered everyday clothing and accessories at Formlane.',
    )
  }, [])
  return (
    <>
      <section className={styles.hero}>
        <picture>
          <source
            media="(max-width: 700px)"
            srcSet="/images/editorial/hero-mobile-800.webp 800w, /images/editorial/hero-mobile.webp 1600w"
            sizes="100vw"
          />
          <img
            src="/images/editorial/hero-desktop.webp"
            srcSet="/images/editorial/hero-desktop-800.webp 800w, /images/editorial/hero-desktop.webp 1600w"
            sizes="100vw"
            alt=""
            fetchPriority="high"
            width="1600"
            height="700"
          />
        </picture>
        <div className={styles.heroCopy}>
          <h1>
            Everyday
            <br /> Forms
          </h1>
          <a className={styles.button} href="/shop">
            Shop collection
          </a>
        </div>
      </section>
      <section className={styles.section}>
        <div className={styles.sectionHead}>
          <h2>New Arrivals</h2>
          <a href="/shop">
            View all <span aria-hidden="true">↗</span>
          </a>
        </div>
        <Result state={products}>
          {(listing) =>
            listing.data.length ? (
              <ProductGrid products={listing.data} />
            ) : (
              <p className={styles.message}>New arrivals are coming soon.</p>
            )
          }
        </Result>
      </section>
      <section className={styles.section}>
        <div className={styles.sectionHead}>
          <h2>Shop by Category</h2>
        </div>
        <div className={styles.categories}>
          {(['women', 'men', 'accessories'] as const).map((category) => (
            <a key={category} href={`/collections/${category}`}>
              <img
                src={`/images/editorial/category-${category}.webp`}
                srcSet={`/images/editorial/category-${category}-800.webp 800w, /images/editorial/category-${category}.webp 1254w`}
                sizes="(max-width: 700px) 33vw, 33vw"
                alt=""
                width="800"
                height="1000"
                loading="lazy"
              />
              <div>
                <h3>{category[0]!.toUpperCase() + category.slice(1)}</h3>
                <span aria-hidden="true">↗</span>
              </div>
            </a>
          ))}
        </div>
      </section>
      <section className={`${styles.section} ${styles.editorial}`}>
        <img
          src="/images/editorial/editorial-one.webp"
          srcSet="/images/editorial/editorial-one-800.webp 800w, /images/editorial/editorial-one.webp 1600w"
          sizes="(max-width: 700px) 50vw, 33vw"
          alt="A quiet moment in the Formlane collection"
          width="900"
          height="1100"
          loading="lazy"
        />
        <div>
          <p className={styles.eyebrow}>THE FORMLANE EDIT</p>
          <h2>
            Considered pieces.
            <br />
            Everyday ease.
          </h2>
          <p>Clothes to live in, made for the moments that make up your day.</p>
          <a className={styles.textLink} href="/shop">
            Explore the collection ↗
          </a>
        </div>
        <img
          className={styles.editorialSecond}
          src="/images/editorial/editorial-two.webp"
          srcSet="/images/editorial/editorial-two-800.webp 800w, /images/editorial/editorial-two.webp 1600w"
          sizes="(max-width: 700px) 50vw, 33vw"
          alt="A closer look at the collection"
          width="800"
          height="1000"
          loading="lazy"
        />
      </section>
    </>
  )
}
function Collection({
  category,
  searching,
}: {
  category?: string
  searching?: boolean
}) {
  const params = new URLSearchParams(window.location.search)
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
          />
          <button className={styles.button}>Search</button>
        </form>
      )}
      <form
        className={styles.filters}
        method="get"
        onSubmit={(event) => {
          event.preventDefault()
          const next = filterQuery(new FormData(event.currentTarget))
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
      </form>
      <Result state={listing}>
        {(data) => (
          <>
            <p className={styles.count}>
              {data.pagination.total}{' '}
              {data.pagination.total === 1 ? 'piece' : 'pieces'}
            </p>
            {data.data.length ? (
              <ProductGrid products={data.data} />
            ) : (
              <p className={styles.message}>
                No pieces found. Try a different search or filter.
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
function ProductPage({ slug }: { slug: string }) {
  const state = useResource<{ data: Detail }>(
    `/api/products/${encodeURIComponent(slug)}`,
  )
  const [color, setColor] = useState('')
  const [size, setSize] = useState('')
  const [photo, setPhoto] = useState(0)
  const [imageError, setImageError] = useState(false)
  useEffect(() => {
    updateMetadata(
      state.status === 'ready'
        ? `${state.data.data.name} — Formlane`
        : 'Product — Formlane',
      state.status === 'ready'
        ? state.data.data.description
        : 'Explore the Formlane collection.',
    )
  }, [state])
  if (state.status === 'error' && state.message === 'not-found')
    return <NotFound />
  return (
    <section className={`${styles.section} ${styles.product}`}>
      <Result state={state}>
        {({ data: product }) => {
          const selectedColor = color || product.colors[0]?.slug
          const hasAvailableSize = product.variants.some(
            (v) => v.color.slug === selectedColor && v.available,
          )
          const selected = product.variants.find(
            (v) => v.color.slug === selectedColor && v.size.code === size,
          )
          const base = `/images/products/${product.slug}`
          const mainImage = product.images[0]?.path
          const hasModel =
            Boolean(productImages[product.slug]) &&
            mainImage === `${base}/main.webp`
          return (
            <>
              <div className={styles.gallery}>
                {mainImage && !imageError ? (
                  <img
                    src={photo && hasModel ? `${base}/model.webp` : mainImage}
                    srcSet={
                      Object.hasOwn(productImages, product.slug) &&
                      mainImage === `${base}/main.webp`
                        ? `${base}/${photo && hasModel ? 'model' : 'main'}-400.webp 400w, ${base}/${photo && hasModel ? 'model' : 'main'}-800.webp 800w`
                        : undefined
                    }
                    sizes="(max-width: 700px) 100vw, 50vw"
                    alt={`${product.name}${photo ? ' styled on a model' : ''}`}
                    onError={() => setImageError(true)}
                    width="800"
                    height="1000"
                  />
                ) : (
                  <p>Image coming soon</p>
                )}
                <div className={styles.galleryControls}>
                  <button
                    aria-pressed={photo === 0}
                    onClick={() => {
                      setPhoto(0)
                      setImageError(false)
                    }}
                  >
                    Product view
                  </button>
                  {hasModel && (
                    <button
                      aria-pressed={photo === 1}
                      onClick={() => {
                        setPhoto(1)
                        setImageError(false)
                      }}
                    >
                      Model view
                    </button>
                  )}
                </div>
              </div>
              <div className={styles.productInfo}>
                <p className={styles.eyebrow}>
                  {product.category.name} / {product.productType.name}
                </p>
                <h1>{product.name}</h1>
                <p className={styles.price}>{price(product.price)}</p>
                <p>{product.description}</p>
                <p className={styles.photoNote}>
                  Photography shows one color; available colors may vary.
                </p>
                <fieldset>
                  <legend>Color</legend>
                  <div className={styles.options}>
                    {product.colors.map((c) => (
                      <button
                        type="button"
                        key={c.slug}
                        className={
                          selectedColor === c.slug ? styles.selected : ''
                        }
                        aria-pressed={selectedColor === c.slug}
                        onClick={() => {
                          setColor(c.slug)
                          setSize('')
                        }}
                      >
                        <span
                          className={styles.swatch}
                          style={{ backgroundColor: c.hex }}
                        />
                        {c.name}
                      </button>
                    ))}
                  </div>
                </fieldset>
                <fieldset>
                  <legend>Size</legend>
                  <div className={styles.options}>
                    {product.sizes.map((s) => {
                      const v = product.variants.find(
                        (x) =>
                          x.color.slug === selectedColor &&
                          x.size.code === s.code,
                      )
                      return (
                        <button
                          type="button"
                          key={s.code}
                          disabled={!v?.available}
                          aria-pressed={size === s.code}
                          className={size === s.code ? styles.selected : ''}
                          onClick={() => setSize(s.code)}
                        >
                          {s.name}
                          {!v?.available && ' — unavailable'}
                        </button>
                      )
                    })}
                  </div>
                </fieldset>
                <p role="status">
                  {!product.available
                    ? 'Currently unavailable'
                    : !hasAvailableSize
                      ? 'No sizes available in this color'
                      : size
                        ? selected?.available
                          ? 'Available'
                          : 'Unavailable'
                        : 'Select a size to check availability'}
                </p>
                <p className={styles.future}>
                  Shopping bag and checkout are coming soon.
                </p>
                <details>
                  <summary>Materials</summary>
                  <p>{product.materials}</p>
                </details>
                <details>
                  <summary>Care</summary>
                  <p>{product.careInstructions}</p>
                </details>
              </div>
            </>
          )
        }}
      </Result>
    </section>
  )
}
function NotFound() {
  useEffect(() => {
    updateMetadata('Not found — Formlane', 'This page could not be found.')
  }, [])
  return (
    <section className={`${styles.section} ${styles.notFound}`}>
      <h1>Page not found.</h1>
      <p>We couldn’t find what you’re looking for.</p>
      <a className={styles.button} href="/shop">
        Explore the collection
      </a>
    </section>
  )
}
export function App() {
  const path = window.location.pathname
  let page: ReactNode
  if (path === '/') page = <Home />
  else if (path === '/shop') page = <Collection />
  else if (path === '/search') page = <Collection searching />
  else if (/^\/collections\/(women|men|accessories)$/.test(path))
    page = <Collection category={path.split('/')[2]} />
  else if (/^\/products\/[a-z0-9-]+$/.test(path))
    page = <ProductPage slug={decodeURIComponent(path.split('/')[2]!)} />
  else page = <NotFound />
  return <Layout>{page}</Layout>
}

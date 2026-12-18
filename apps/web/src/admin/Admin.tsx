import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useAuth } from '../auth/AuthProvider'
import styles from './Admin.module.css'
import { money, SalesChart } from './SalesChart'
import { Icon } from './Icons'
import { Products } from './Products'
import { Inventory } from './Inventory'

import {
  activitySchema,
  dashboardSchema,
  type Activity,
  type Dashboard,
} from './contracts'

const navigation = [
  ['Dashboard', '/admin'],
  ['Products', '/admin/products'],
  ['Inventory', '/admin/inventory'],
  ['Orders', ''],
  ['Discounts', ''],
  ['Activity log', '/admin/activity'],
] as const
// Previous dashboard links encoded the dates alongside the 30-day preset.
// Canonicalize only genuine 30-day legacy links; the API rejects mixed filters.
function currentUrl() {
  const { pathname, search } = window.location
  const params = new URLSearchParams(search)
  const keys = [...params.keys()]
  const from = params.get('from'),
    to = params.get('to')
  const start =
    from && /^\d{4}-\d{2}-\d{2}$/.test(from)
      ? Date.parse(`${from}T00:00:00Z`)
      : NaN
  const end =
    to && /^\d{4}-\d{2}-\d{2}$/.test(to) ? Date.parse(`${to}T00:00:00Z`) : NaN
  if (
    pathname === '/admin' &&
    keys.length === 3 &&
    new Set(keys).size === 3 &&
    params.get('preset') === '30' &&
    Number.isFinite(start) &&
    Number.isFinite(end) &&
    new Date(start).toISOString().slice(0, 10) === from &&
    new Date(end).toISOString().slice(0, 10) === to &&
    end - start === 29 * 86400000
  ) {
    history.replaceState(history.state, '', '/admin?preset=30')
    return '/admin?preset=30'
  }
  return pathname + search
}
export function Admin() {
  const auth = useAuth(),
    id = auth.customer!.id
  const [url, setUrl] = useState(() => currentUrl())
  const [retry, setRetry] = useState(0),
    [drawer, setDrawer] = useState(false),
    [collapsed, setCollapsed] = useState(false)
  const [state, setState] = useState<
    | { kind: 'loading' }
    | { kind: 'error' }
    | { kind: 'forbidden' }
    | { kind: 'ready'; data: Dashboard | Activity }
  >({ kind: 'loading' })
  const [signOutError, setSignOutError] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null),
    drawerRef = useRef<HTMLElement>(null)
  const lastUrl = useRef(url)
  const activity = url.split('?')[0] === '/admin/activity'
  const products = url.split('?')[0]?.startsWith('/admin/products') ?? false
  const inventory = url.split('?')[0] === '/admin/inventory'
  const navigate = useCallback((next: string) => {
    if (lastUrl.current === next) return
    lastUrl.current = next
    history.pushState(null, '', next)
    setState({ kind: 'loading' })
    setUrl(next)
  }, [])
  useEffect(() => {
    const pop = () => {
      const next = currentUrl()
      if (next === lastUrl.current) return
      lastUrl.current = next
      setState({ kind: 'loading' })
      setUrl(next)
    }
    addEventListener('popstate', pop)
    return () => removeEventListener('popstate', pop)
  }, [])
  useEffect(() => {
    if (products || inventory) return
    const controller = new AbortController()
    setState({ kind: 'loading' })
    const query = url.includes('?') ? url.slice(url.indexOf('?')) : ''
    void auth
      .authenticatedFetch(
        `/api/auth/admin/${activity ? 'activity' : 'dashboard'}${query}`,
        {
          signal: controller.signal,
          cache: 'no-store',
          headers: { 'X-Formlane-Account': id },
        },
        id,
      )
      .then(async (res) => {
        if (controller.signal.aborted) return
        if (res.status === 403) {
          setState({ kind: 'forbidden' })
          return
        }
        if (!res.ok) throw new Error()
        const raw: unknown = await res.json()
        const parsed = activity
          ? activitySchema.safeParse(raw)
          : dashboardSchema.safeParse(raw)
        if (
          !parsed.success ||
          (!activity &&
            'identity' in parsed.data &&
            parsed.data.identity.id !== id)
        )
          throw new Error('Invalid administrator response')
        if (!controller.signal.aborted)
          setState({ kind: 'ready', data: parsed.data })
      })
      .catch(() => {
        if (!controller.signal.aborted) setState({ kind: 'error' })
      })
    return () => controller.abort()
  }, [url, retry, id, activity, products, inventory, auth.authenticatedFetch])
  useEffect(() => {
    if (!drawer) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const first = drawerRef.current?.querySelector<HTMLElement>('a, button')
    first?.focus()
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDrawer(false)
        toggle.current?.focus()
      } else if (event.key === 'Tab') {
        const nodes = Array.from(
          drawerRef.current?.querySelectorAll<HTMLElement>(
            'a[href], button:not(:disabled)',
          ) ?? [],
        )
        if (!nodes.length) return
        const index = nodes.indexOf(document.activeElement as HTMLElement)
        if (event.shiftKey && index <= 0) {
          event.preventDefault()
          nodes.at(-1)?.focus()
        } else if (!event.shiftKey && index === nodes.length - 1) {
          event.preventDefault()
          nodes[0]?.focus()
        }
      }
    }
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('keydown', key)
      document.body.style.overflow = previous
    }
  }, [drawer])
  const close = () => {
    setDrawer(false)
    toggle.current?.focus()
  }
  const sidebar = (
    <>
      <div className={styles.brand}>
        <strong className={styles.wordmark}>FORMLANE</strong>
        <strong className={styles.monogram} aria-label="Formlane">
          F
        </strong>
        <span>STORE ADMIN</span>
      </div>
      <nav aria-label="Admin navigation">
        {navigation.map(([label, href]) =>
          href ? (
            <a
              key={label}
              aria-label={label}
              data-tooltip={label}
              href={href}
              aria-current={
                (
                  inventory
                    ? href === '/admin/inventory'
                    : products
                      ? href === '/admin/products'
                      : activity
                        ? href === '/admin/activity'
                        : href === '/admin'
                )
                  ? 'page'
                  : undefined
              }
            >
              <Icon name={label} />
              <span className={styles.navText}>{label}</span>
            </a>
          ) : (
            <span
              className={styles.unavailable}
              key={label}
              tabIndex={collapsed ? 0 : undefined}
              aria-label={`${label}, coming soon`}
              data-tooltip={`${label} — coming soon`}
            >
              <Icon name={label} />
              <span className={styles.navText}>
                {label} <small>Coming soon</small>
              </span>
            </span>
          ),
        )}
      </nav>
      <div className={styles.sidebarBottom}>
        <a href="/" aria-label="View store" data-tooltip="View store">
          <Icon name="View store" />
          <span className={styles.bottomText}>View store ↗</span>
        </a>
        <button
          aria-label="Sign out"
          data-tooltip="Sign out"
          onClick={() => {
            void auth
              .logout()
              .then(() => {
                location.href = '/'
              })
              .catch(() => setSignOutError(true))
          }}
        >
          <Icon name="Sign out" />
          <span className={styles.bottomText}>Sign out</span>
        </button>
        {signOutError && <p role="alert">Could not sign out. Try again.</p>}
      </div>
    </>
  )
  return (
    <div className={`${styles.shell} ${collapsed ? styles.collapsed : ''}`}>
      <aside className={styles.sidebar}>{sidebar}</aside>
      {drawer && (
        <div
          className={styles.overlay}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) close()
          }}
        >
          <aside
            ref={drawerRef}
            className={styles.mobileDrawer}
            role="dialog"
            aria-modal="true"
            aria-label="Admin navigation"
          >
            <button
              className={styles.close}
              onClick={close}
              aria-label="Close navigation"
            >
              ×
            </button>
            {sidebar}
          </aside>
        </div>
      )}
      <div className={styles.main}>
        <header className={styles.topbar}>
          <button
            ref={toggle}
            className={styles.menu}
            aria-label="Toggle navigation"
            aria-expanded={
              typeof window.matchMedia === 'function' &&
              window.matchMedia('(max-width: 1023px)').matches
                ? drawer
                : !collapsed
            }
            onClick={() => {
              if (matchMedia('(max-width: 1023px)').matches) setDrawer(true)
              else setCollapsed(!collapsed)
            }}
          >
            <Icon name="Menu" />
          </button>
          <span className={styles.sandbox}>Sandbox</span>
          <span className={styles.avatar} aria-hidden="true">
            {auth.customer!.firstName.slice(0, 1).toUpperCase()}
          </span>
          <span>{auth.customer!.firstName}</span>
        </header>
        <main className={styles.content} id="main">
          {products ? (
            <Products key={id} />
          ) : inventory ? (
            <Inventory key={id} />
          ) : state.kind === 'loading' ? (
            <p role="status">Loading admin data…</p>
          ) : state.kind === 'forbidden' ? (
            <div>
              <h1>Access denied</h1>
              <p>Administrator access is required.</p>
              <a href="/">View store</a>
            </div>
          ) : state.kind === 'error' ? (
            <div role="alert">
              <h1>Unable to load admin data</h1>
              <p>Please try again.</p>
              <button onClick={() => setRetry(retry + 1)}>Retry</button>
            </div>
          ) : activity ? (
            <ActivityView data={state.data as Activity} navigate={navigate} />
          ) : (
            <DashboardView data={state.data as Dashboard} navigate={navigate} />
          )}
        </main>
      </div>
    </div>
  )
}
function DashboardView({
  data,
  navigate,
}: {
  data: Dashboard
  navigate: (url: string) => void
}) {
  const params = new URLSearchParams(location.search),
    current =
      params.get('preset') === '30' ? '30' : params.get('from') ? 'custom' : '7'
  const [dateError, setDateError] = useState('')
  const [mode, setMode] = useState(current),
    [from, setFrom] = useState(data.range.from),
    [to, setTo] = useState(data.range.to)
  useEffect(() => {
    setMode(current)
    setFrom(data.range.from)
    setTo(data.range.to)
  }, [current, data.range.from, data.range.to])
  const select = (value: string) => {
    setMode(value)
    if (value === '7') navigate('/admin')
    if (value === '30') navigate('/admin?preset=30')
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const days =
      (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
      86400000
    if (!Number.isFinite(days) || days < 0 || days >= 366) {
      setDateError('Choose a range of up to 366 days.')
      return
    }
    setDateError('')
    navigate(
      `/admin?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    )
  }
  return (
    <>
      <div className={styles.heading}>
        <h1>Dashboard</h1>
        <div>
          <label className={styles.sr} htmlFor="period">
            Sales date range
          </label>
          <select
            id="period"
            value={mode}
            onChange={(e) => select(e.target.value)}
          >
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="custom">Custom dates</option>
          </select>
        </div>
      </div>
      {mode === 'custom' && (
        <form className={styles.dates} onSubmit={submit}>
          <label>
            From{' '}
            <input
              type="date"
              required
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
          <label>
            To{' '}
            <input
              type="date"
              required
              min={from}
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </label>
          <button>Apply dates</button>
          {dateError && <p role="alert">{dateError}</p>}
        </form>
      )}
      <div className={styles.metrics}>
        {[
          ['Sandbox sales', money(data.totals.sales)],
          ['Orders', data.totals.count],
          ['Avg. order', money(data.totals.average)],
          ['Low stock', `${data.totals.lowStockCount} variants`],
        ].map(([label, value]) => (
          <div key={label}>
            <span>{label}</span>
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      <div className={styles.panels}>
        <section>
          <h2>Sandbox sales</h2>
          <SalesChart daily={data.daily} />
        </section>
        <section>
          <h2>Low stock</h2>
          <p className={styles.muted}>
            {data.totals.outOfStockCount} out of stock
          </p>
          {data.stock.length ? (
            data.stock.map(({ quantity, variant }) => (
              <div className={styles.stock} key={variant.id}>
                {variant.product.images[0] ? (
                  <img
                    src={variant.product.images[0].path}
                    alt={variant.product.images[0].alt}
                  />
                ) : (
                  <div className={styles.placeholder} aria-hidden="true" />
                )}
                <div>
                  <strong>{variant.product.name}</strong>
                  <span>
                    {variant.color.name} · {variant.size.name}
                  </span>
                </div>
                <b>{quantity} left</b>
              </div>
            ))
          ) : (
            <p>No low-stock variants.</p>
          )}
        </section>
      </div>
      <section className={styles.orders}>
        <h2>Recent orders</h2>
        {data.recent.length ? (
          <div className={styles.tableWrap}>
            <table>
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Customer</th>
                  <th>Status</th>
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                {data.recent.map((order) => (
                  <tr key={order.id}>
                    <td>{order.reference}</td>
                    <td>{order.fullName}</td>
                    <td>
                      <span className={styles.badge}>
                        {order.status.toLowerCase()}
                      </span>
                    </td>
                    <td>{money(order.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>No orders in this period.</p>
        )}
      </section>
    </>
  )
}
function ActivityView({
  data,
  navigate,
}: {
  data: Activity
  navigate: (url: string) => void
}) {
  return (
    <section>
      <h1>Activity log</h1>
      {data.data.length ? (
        <div className={styles.tableWrap}>
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Action</th>
                <th>Actor</th>
                <th>Customer ID</th>
              </tr>
            </thead>
            <tbody>
              {data.data.map((event) => (
                <tr key={event.id}>
                  <td>
                    {new Date(event.createdAt).toLocaleString('en-PH', {
                      timeZone: 'Asia/Manila',
                    })}
                  </td>
                  <td>{event.action.replaceAll('_', ' ').toLowerCase()}</td>
                  <td>
                    {event.actorKind === 'LOCAL_PROVISIONER'
                      ? 'Local provisioner'
                      : 'Administrator'}
                  </td>
                  <td>{event.resourceId}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>No activity yet.</p>
      )}
      <div className={styles.pagination}>
        <button
          disabled={data.pagination.page <= 1}
          onClick={() =>
            navigate(`/admin/activity?page=${data.pagination.page - 1}`)
          }
        >
          Previous
        </button>
        <span>
          Page {data.pagination.page} of{' '}
          {Math.max(1, data.pagination.totalPages)}
        </span>
        <button
          disabled={data.pagination.page >= data.pagination.totalPages}
          onClick={() =>
            navigate(`/admin/activity?page=${data.pagination.page + 1}`)
          }
        >
          Next
        </button>
      </div>
    </section>
  )
}

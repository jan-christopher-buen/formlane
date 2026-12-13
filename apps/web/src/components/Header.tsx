import { useEffect, useRef, useState } from 'react'
import styles from '../App.module.css'
import { useShopping } from '../shopping/ShoppingProvider'
import { useAuth } from '../auth/AuthProvider'
import shoppingStyles from '../shopping/Shopping.module.css'

function Icon({
  name,
}: {
  name: 'search' | 'account' | 'heart' | 'bag' | 'menu' | 'close'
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
      ) : name === 'account' ? (
        <>
          <circle cx="12" cy="7" r="4" />
          <path d="M4 21a8 8 0 0 1 16 0Z" />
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
export function Header() {
  const { wishlist, cart, open } = useShopping()
  const { customer } = useAuth()
  const quantity = cart.reduce((n, item) => n + item.quantity, 0)
  const [panel, setPanel] = useState<'menu' | 'search' | null>(null)
  const menu = panel === 'menu'
  const search = panel === 'search'
  const menuButton = useRef<HTMLButtonElement>(null)
  const searchButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (search) searchButton.current?.focus()
        else if (menu) menuButton.current?.focus()
        setPanel(null)
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [menu, search])
  useEffect(() => {
    const media = window.matchMedia?.('(max-width: 700px)')
    const close = () => setPanel(null)
    media?.addEventListener('change', close)
    return () => media?.removeEventListener('change', close)
  }, [])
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
          onClick={() => setPanel(menu ? null : 'menu')}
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
            onClick={() => setPanel(search ? null : 'search')}
          >
            <Icon name="search" />
          </button>
          <a
            className={shoppingStyles.headerControl}
            href={customer ? '/account' : '/sign-in'}
            aria-label={customer ? 'Account' : 'Sign in'}
          >
            <Icon name="account" />
          </a>
          <a
            className={shoppingStyles.headerControl}
            aria-label={`Wishlist (${wishlist.length})`}
            href="/wishlist"
          >
            <Icon name="heart" />
            <span aria-hidden="true">{wishlist.length || ''}</span>
          </a>
          <button
            className={shoppingStyles.headerControl}
            aria-label={`Shopping bag (${quantity})`}
            onClick={() => {
              setPanel(null)
              open()
            }}
          >
            <Icon name="bag" />
            <span aria-hidden="true">{quantity || ''}</span>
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
            pattern=".*\S.*"
            title="Enter a search term"
            autoFocus
            placeholder="What are you looking for?"
          />
          <button type="submit">Search</button>
        </form>
      )}
    </>
  )
}

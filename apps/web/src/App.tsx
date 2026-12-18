import { useMemo, type ReactNode } from 'react'
import { AuthProvider, useAuth } from './auth/AuthProvider'
import { AuthPage, AccountPage } from './auth/AuthPages'
import { ReviewBag } from './auth/ReviewBag'
import { Header } from './components/Header'
import { Footer } from './components/Footer'
import { Home } from './pages/Home'
import { Collection } from './pages/Collection'
import { ProductPage } from './pages/ProductPage'
import { NotFound } from './pages/NotFound'
import { ShoppingProvider } from './shopping/ShoppingProvider'
import { CartDrawer, CartPage } from './shopping/CartViews'
import { WishlistPage } from './shopping/WishlistPage'
import { CheckoutPage, CheckoutHeader } from './checkout/CheckoutPage'
import checkoutStyles from './checkout/Checkout.module.css'
import { Confirmation } from './checkout/Confirmation'
import { Orders } from './checkout/Orders'
import { Admin } from './admin/Admin'

function Layout({ children }: { children: ReactNode }) {
  return (
    <>
      <Header />
      <main id="main">{children}</main>
      <Footer />
      <CartDrawer />
    </>
  )
}
export function App() {
  return (
    <AuthProvider>
      <RoutedApp />
    </AuthProvider>
  )
}
function RoutedApp() {
  const auth = useAuth()
  const account = useMemo(() => {
    const id = auth.customer?.id
    if (!id) return undefined
    return {
      id,
      signOut: auth.logout,
      fetch: (url: string, options: RequestInit) =>
        auth.authenticatedFetch(url, options, id),
      request: (path: string, body: unknown, method?: string) =>
        auth.request(path, body, method, id),
    }
  }, [auth.customer?.id, auth.request, auth.authenticatedFetch, auth.logout])
  const path = window.location.pathname
  let page: ReactNode
  if (auth.status === 'loading')
    return <p role="status">Checking your session…</p>
  if (auth.status === 'error')
    return (
      <p role="alert">
        Could not check your session.{' '}
        <button onClick={() => void auth.refresh().catch(() => {})}>
          Try again
        </button>
      </p>
    )
  if (
    path === '/admin' ||
    path === '/admin/activity' ||
    path === '/admin/inventory' ||
    path === '/admin/products' ||
    path === '/admin/products/new' ||
    /^\/admin\/products\/[^/]+\/edit$/.test(path)
  ) {
    if (!auth.customer)
      return (
        <main>
          <p>
            Please{' '}
            <a
              href={`/sign-in?returnTo=${encodeURIComponent(path + location.search)}`}
            >
              sign in
            </a>{' '}
            to access administration.
          </p>
        </main>
      )
    return <Admin key={auth.customer.id} />
  }
  const protectedPage =
    ['/account', '/account/security', '/review-bag'].includes(path) ||
    path === '/account/orders' ||
    /^\/account\/orders\/FL-[A-F0-9]{24}$/.test(path) ||
    path === '/checkout' ||
    /^\/checkout\/confirmation\/FL-[A-F0-9]{24}$/.test(path)
  if (path === '/checkout' && !auth.customer)
    page = (
      <>
        <CheckoutHeader />
        <main
          id="main"
          className={`${checkoutStyles.page} ${checkoutStyles.guest}`}
        >
          <h1>Sign in to checkout</h1>
          <p>
            Sign in or create an account to continue with your shopping bag.
          </p>
          <div className={checkoutStyles.actions}>
            <a
              className={checkoutStyles.button}
              href="/sign-in?returnTo=%2Fcheckout"
            >
              Sign in
            </a>
            <a
              className={checkoutStyles.secondary}
              href="/create-account?returnTo=%2Fcheckout"
            >
              Create account
            </a>
            <a className={checkoutStyles.secondary} href="/cart">
              Back to bag
            </a>
          </div>
        </main>
      </>
    )
  else if (protectedPage && !auth.customer)
    page = (
      <p>
        Please{' '}
        <a href={`/sign-in?returnTo=${encodeURIComponent(path)}`}>sign in</a> to
        view your account.
      </p>
    )
  else if (
    path === '/sign-in' ||
    path === '/create-account' ||
    path === '/verify-email' ||
    path === '/forgot-password' ||
    path === '/resend-verification' ||
    path === '/reset-password'
  )
    page = (
      <AuthPage
        mode={
          path.slice(1) as
            | 'sign-in'
            | 'create-account'
            | 'verify-email'
            | 'forgot-password'
            | 'resend-verification'
            | 'reset-password'
        }
      />
    )
  else if (path === '/checkout') page = <CheckoutPage />
  else if (/^\/checkout\/confirmation\/FL-[A-F0-9]{24}$/.test(path))
    page = <Confirmation reference={path.split('/')[3]!} />
  else if (path === '/account/orders') page = <Orders />
  else if (/^\/account\/orders\/FL-[A-F0-9]{24}$/.test(path))
    page = <Orders reference={path.split('/')[3]!} />
  else if (path === '/account') page = <AccountPage />
  else if (path === '/account/security') page = <AccountPage security />
  else if (path === '/review-bag') page = <ReviewBag />
  else if (path === '/') page = <Home />
  else if (path === '/wishlist') page = <WishlistPage />
  else if (path === '/cart') page = <CartPage />
  else if (path === '/shop') page = <Collection />
  else if (path === '/search') page = <Collection searching />
  else if (/^\/collections\/(women|men|accessories)$/.test(path))
    page = <Collection category={path.split('/')[2]} />
  else if (/^\/products\/[a-z0-9-]+$/.test(path))
    page = <ProductPage slug={decodeURIComponent(path.split('/')[2]!)} />
  else page = <NotFound />
  return (
    <ShoppingProvider key={account?.id ?? 'guest'} account={account}>
      {path === '/checkout' || path.startsWith('/checkout/confirmation/') ? (
        page
      ) : (
        <Layout>{page}</Layout>
      )}
    </ShoppingProvider>
  )
}

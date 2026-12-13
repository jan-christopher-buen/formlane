import type { ReactNode } from 'react'
import { Header } from './components/Header'
import { Footer } from './components/Footer'
import { Home } from './pages/Home'
import { Collection } from './pages/Collection'
import { ProductPage } from './pages/ProductPage'
import { NotFound } from './pages/NotFound'
import { ShoppingProvider } from './shopping/ShoppingProvider'
import { CartDrawer, CartPage } from './shopping/CartViews'
import { WishlistPage } from './shopping/WishlistPage'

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
  const path = window.location.pathname
  let page: ReactNode
  if (path === '/') page = <Home />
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
    <ShoppingProvider>
      <Layout>{page}</Layout>
    </ShoppingProvider>
  )
}

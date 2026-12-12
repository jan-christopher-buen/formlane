import type { ReactNode } from 'react'
import { Header } from './components/Header'
import { Footer } from './components/Footer'
import { Home } from './pages/Home'
import { Collection } from './pages/Collection'
import { ProductPage } from './pages/ProductPage'
import { NotFound } from './pages/NotFound'

function Layout({ children }: { children: ReactNode }) {
  return (
    <>
      <Header />
      <main id="main">{children}</main>
      <Footer />
    </>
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

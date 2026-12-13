import { useEffect, useState } from 'react'
import { z } from 'zod'
import { price } from '../api'
import { updateMetadata } from '../metadata'
import { useShopping } from './ShoppingProvider'
import { WishlistButton } from './WishlistButton'
import { ShoppingImage } from './ShoppingImage'
import styles from './Shopping.module.css'
const item = z.object({
  name: z.string(),
  slug: z.string(),
  price: z.number(),
  available: z.boolean(),
  image: z.object({ path: z.string(), alt: z.string() }).nullable(),
})
export function WishlistPage() {
  const { wishlist, toggle } = useShopping()
  useEffect(() => {
    updateMetadata('Wishlist — Formlane', 'Your saved Formlane pieces.')
  }, [])
  const [items, setItems] = useState<z.infer<typeof item>[]>([])
  const [status, setStatus] = useState<'loading' | 'error' | 'ready'>('loading')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    if (!wishlist.length) {
      setItems([])
      setStatus('ready')
      return () => controller.abort()
    }
    setStatus('loading')
    fetch('/api/wishlist/products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slugs: wishlist }),
      signal: controller.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw new Error()
        return z.object({ data: z.array(item) }).parse(await r.json())
      })
      .then((r) => {
        if (!controller.signal.aborted) {
          setItems(r.data)
          setStatus('ready')
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus('error')
      })
    return () => controller.abort()
  }, [wishlist, attempt])
  return (
    <section className={styles.page}>
      <div className={styles.heading}>
        <h1>
          Wishlist <small>({wishlist.length})</small>
        </h1>
        <a href="/shop">Continue shopping ↗</a>
      </div>
      {!wishlist.length ? (
        <p>
          Your wishlist is empty. <a href="/shop">Continue shopping</a>
        </p>
      ) : status === 'loading' ? (
        <p role="status">Loading wishlist…</p>
      ) : status === 'error' ? (
        <p role="alert">
          Unable to load your wishlist.{' '}
          <button onClick={() => setAttempt((x) => x + 1)}>Try again</button>
        </p>
      ) : (
        <div className={styles.wishlistGrid}>
          {wishlist.map((slug) => {
            const p = items.find((x) => x.slug === slug)
            return p ? (
              <article className={styles.wishCard} key={slug}>
                <a href={`/products/${slug}`} aria-label={`View ${p.name}`}>
                  <ShoppingImage
                    slug={slug}
                    image={p.image}
                    sizes="(max-width: 700px) 50vw, 25vw"
                  />
                </a>
                <WishlistButton slug={slug} name={p.name} overlay />
                <div className={styles.wishMeta}>
                  <a href={`/products/${slug}`}>{p.name}</a>
                  <span>{price(p.price)}</span>
                </div>
                {!p.available && <p>Out of stock</p>}
                <a className={styles.wishAction} href={`/products/${slug}`}>
                  Select options
                </a>
              </article>
            ) : (
              <article key={slug}>
                <p>This saved item is no longer available.</p>
                <button
                  aria-label={`Remove unavailable item ${slug} from wishlist`}
                  onClick={() => toggle(slug)}
                >
                  Remove from wishlist
                </button>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}

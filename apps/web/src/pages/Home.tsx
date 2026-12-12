import { useEffect } from 'react'
import type { Listing } from '../api'
import { useResource } from '../hooks/useResource'
import { updateMetadata } from '../metadata'
import { ProductGrid } from '../components/ProductGrid'
import { Result } from '../components/Result'
import styles from '../App.module.css'

export function Home() {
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
            height="582"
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
                width="1254"
                height="1254"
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
          width="1600"
          height="763"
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
          width="1600"
          height="667"
          loading="lazy"
        />
      </section>
    </>
  )
}

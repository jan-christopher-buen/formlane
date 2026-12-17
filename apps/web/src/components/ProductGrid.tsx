import { useState } from 'react'
import { uploadedSources } from '../imageSources'
import { price, type Product } from '../api'
import styles from '../App.module.css'
import imageManifest from '../image-manifest.json'
import { WishlistButton } from '../shopping/WishlistButton'
const productImages: Record<string, boolean> = imageManifest

function ProductCard({ product }: { product: Product }) {
  const [hovered, setHovered] = useState(false)
  const [imageFailed, setImageFailed] = useState(false)
  const base = `/images/products/${product.slug}`
  const hasLocalImages =
    Object.hasOwn(productImages, product.slug) &&
    product.image?.path === `${base}/main.webp`
  return (
    <article className={styles.card} style={{ position: 'relative' }}>
      <WishlistButton slug={product.slug} name={product.name} overlay />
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
                    : uploadedSources(product.image.path)
                }
                sizes="(max-width: 700px) 50vw, 25vw"
                alt=""
                width={uploadedSources(product.image.path) ? undefined : 800}
                height={uploadedSources(product.image.path) ? undefined : 800}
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
                  height="800"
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
export function ProductGrid({ products }: { products: Product[] }) {
  return (
    <div className={styles.grid}>
      {products.map((p) => (
        <ProductCard key={p.slug} product={p} />
      ))}
    </div>
  )
}

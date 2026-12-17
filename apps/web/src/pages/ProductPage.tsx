import { useEffect, useState } from 'react'
import { uploadedSources } from '../imageSources'
import { price, type Detail } from '../api'
import { useResource } from '../hooks/useResource'
import { updateMetadata } from '../metadata'
import { Result } from '../components/Result'
import { NotFound } from './NotFound'
import styles from '../App.module.css'
import imageManifest from '../image-manifest.json'
import { useShopping } from '../shopping/ShoppingProvider'
import { WishlistButton } from '../shopping/WishlistButton'
const productImages: Record<string, boolean> = imageManifest

export function ProductPage({ slug }: { slug: string }) {
  const state = useResource<{ data: Detail }>(
    `/api/products/${encodeURIComponent(slug)}`,
  )
  const { add } = useShopping()
  const [adding, setAdding] = useState(false)
  const [addError, setAddError] = useState('')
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
          const photos = product.images.filter(
            (item) => !item.color || item.color === selectedColor,
          )
          const current = photos[photo] || photos[0] || product.images[0]
          const mainImage = current?.path
          const hasModel =
            photos.length <= 1 &&
            Boolean(productImages[product.slug]) &&
            product.images[0]?.path === `${base}/main.webp`
          return (
            <>
              <div
                className={`${styles.gallery} ${photo && hasModel ? styles.galleryModel : ''}`}
              >
                {mainImage && !imageError ? (
                  <img
                    src={photo && hasModel ? `${base}/model.webp` : mainImage}
                    srcSet={
                      Object.hasOwn(productImages, product.slug) &&
                      mainImage === `${base}/main.webp`
                        ? `${base}/${photo && hasModel ? 'model' : 'main'}-400.webp 400w, ${base}/${photo && hasModel ? 'model' : 'main'}-800.webp 800w`
                        : uploadedSources(mainImage)
                    }
                    sizes="(max-width: 700px) 100vw, 50vw"
                    alt={
                      hasModel
                        ? photo
                          ? `${product.name} styled on a model`
                          : product.name
                        : (current?.alt ?? product.name)
                    }
                    onError={() => setImageError(true)}
                    width={uploadedSources(mainImage) ? undefined : 800}
                    height={uploadedSources(mainImage) ? undefined : 800}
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
                  {!hasModel &&
                    photos.slice(1).map((image, index) => (
                      <button
                        key={image.path}
                        aria-pressed={photo === index + 1}
                        onClick={() => {
                          setPhoto(index + 1)
                          setImageError(false)
                        }}
                      >
                        View {index + 2}
                      </button>
                    ))}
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
                <WishlistButton slug={product.slug} name={product.name} />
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
                          setPhoto(0)
                          setImageError(false)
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
                <button
                  className={styles.button}
                  disabled={adding}
                  onClick={async (event) => {
                    const trigger = event.currentTarget
                    if (!selected?.available) {
                      setAddError('Choose an available size and color first.')
                      return
                    }
                    setAdding(true)
                    setAddError('')
                    try {
                      await add(selected.id, trigger)
                    } catch (error) {
                      setAddError(
                        error instanceof Error && !(error instanceof TypeError)
                          ? error.message
                          : 'Could not check availability. Check your connection and try again.',
                      )
                    } finally {
                      setAdding(false)
                    }
                  }}
                >
                  {adding ? 'Checking availability…' : 'Add to bag'}
                </button>
                {addError && <p role="alert">{addError}</p>}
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

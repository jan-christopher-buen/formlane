import { ResponsiveImage } from '../components/ResponsiveImage'
import imageManifest from '../image-manifest.json'
import styles from './Shopping.module.css'

export function ShoppingImage({
  slug,
  image,
  sizes,
}: {
  slug: string
  image: { path: string; alt: string } | null
  sizes: string
}) {
  const base = `/images/products/${slug}`
  const local =
    Object.hasOwn(imageManifest, slug) && image?.path === `${base}/main.webp`
  if (!image)
    return <div className={styles.imageFallback}>Image unavailable</div>
  return (
    <ResponsiveImage
      key={image.path}
      path={image.path}
      fallback={<div className={styles.imageFallback}>Image unavailable</div>}
      srcSet={
        local
          ? `${base}/main-400.webp 400w, ${base}/main-800.webp 800w`
          : undefined
      }
      sizes={local ? sizes : undefined}
      alt={image.alt}
      width={400}
      height={400}
      loading="lazy"
    />
  )
}

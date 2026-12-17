import { useState } from 'react'
import { uploadedSources } from '../imageSources'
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
  const [failed, setFailed] = useState(false)
  const base = `/images/products/${slug}`
  const local =
    Object.hasOwn(imageManifest, slug) && image?.path === `${base}/main.webp`
  if (!image || failed)
    return <div className={styles.imageFallback}>Image unavailable</div>
  return (
    <img
      src={image.path}
      srcSet={
        local
          ? `${base}/main-400.webp 400w, ${base}/main-800.webp 800w`
          : uploadedSources(image.path)
      }
      sizes={local ? sizes : undefined}
      alt={image.alt}
      width={uploadedSources(image.path) ? undefined : 400}
      height={uploadedSources(image.path) ? undefined : 400}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  )
}

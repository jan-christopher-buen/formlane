import { useState } from 'react'
import { uploadedSources } from '../imageSources'
import styles from './Checkout.module.css'

export function CheckoutImage({
  path,
  alt,
  size,
}: {
  path: string | null
  alt: string | null
  size: number
}) {
  const [failed, setFailed] = useState(false)
  if (!path || failed)
    return (
      <div
        className={styles.placeholder}
        role="img"
        aria-label="Image unavailable"
      />
    )
  return (
    <img
      src={path}
      srcSet={uploadedSources(path)}
      alt={alt ?? ''}
      width={uploadedSources(path) ? undefined : size}
      height={uploadedSources(path) ? undefined : size}
      loading="lazy"
      onError={() => setFailed(true)}
    />
  )
}

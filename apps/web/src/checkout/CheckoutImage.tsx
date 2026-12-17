import { ResponsiveImage } from '../components/ResponsiveImage'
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
  const fallback = (
    <div
      className={styles.placeholder}
      role="img"
      aria-label="Image unavailable"
    />
  )
  if (!path) return fallback
  return (
    <ResponsiveImage
      key={path}
      path={path}
      fallback={fallback}
      alt={alt ?? ''}
      width={size}
      height={size}
      loading="lazy"
    />
  )
}

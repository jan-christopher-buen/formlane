import { ResponsiveImage } from '../components/ResponsiveImage'
import type { Item } from './inventoryContracts'
import styles from './Inventory.module.css'

export function Thumbnail({ item }: { item: Item }) {
  const image = item.variant.product.images[0]
  return (
    <div className={styles.thumbnail}>
      {image ? (
        <ResponsiveImage
          path={image.path}
          alt={image.alt}
          fallback={<span>Image unavailable</span>}
        />
      ) : (
        <span>No image</span>
      )}
    </div>
  )
}

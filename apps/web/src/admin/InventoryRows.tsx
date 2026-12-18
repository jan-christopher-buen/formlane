import type { Item } from './inventoryContracts'
import { Thumbnail } from './InventoryThumbnail'
import styles from './Inventory.module.css'

const status = (n: number) =>
  n === 0 ? 'Out of stock' : n <= 5 ? 'Low stock' : 'In stock'
export function InventoryRows({
  items,
  disabled,
  onSelect,
}: {
  items: Item[]
  disabled: boolean
  onSelect: (item: Item, button: HTMLButtonElement) => void
}) {
  return (
    <div className={styles.rows}>
      <div className={styles.rowHead} aria-hidden="true">
        <span /> <strong>Product</strong> <strong>SKU</strong>
        <strong>Stock</strong> <span />
      </div>
      {items.map((item) => (
        <article className={styles.row} key={item.variant.id}>
          <Thumbnail item={item} />
          <div>
            <strong>{item.variant.product.name}</strong>
            <div>
              {item.variant.color.name} / {item.variant.size.name}
            </div>
            <small>
              {!item.variant.active && 'Inactive variant '}
              {item.variant.product.status !== 'ACTIVE' &&
                `${item.variant.product.status.toLowerCase()} product`}
            </small>
          </div>
          <span>{item.variant.sku}</span>
          <span>
            <strong>{item.quantity} units</strong>
            <br />
            <span className={styles.stockStatus}>{status(item.quantity)}</span>
          </span>
          <button
            data-inventory-variant={item.variant.id}
            aria-label={`Adjust stock for ${item.variant.product.name}, ${item.variant.sku}`}
            disabled={disabled}
            onClick={(e) => {
              onSelect(item, e.currentTarget)
            }}
          >
            Adjust stock
          </button>
        </article>
      ))}
    </div>
  )
}

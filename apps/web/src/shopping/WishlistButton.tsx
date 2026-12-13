import { useShopping } from './ShoppingProvider'
import styles from './Shopping.module.css'
export function WishlistButton({
  slug,
  name,
  overlay = false,
}: {
  slug: string
  name: string
  overlay?: boolean
}) {
  const { wishlist, toggle } = useShopping()
  const saved = wishlist.includes(slug)
  return (
    <button
      type="button"
      className={`${styles.heart} ${overlay ? styles.overlayHeart : ''}`}
      aria-label={`${saved ? 'Remove' : 'Save'} ${name} ${saved ? 'from' : 'to'} wishlist`}
      aria-pressed={saved}
      onClick={() => toggle(slug)}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 24 24"
        fill={saved ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="1.5"
      >
        <path d="M20.8 4.8a5.5 5.5 0 0 0-7.8 0L12 5.9l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.4a5.5 5.5 0 0 0 0-7.8Z" />
      </svg>
    </button>
  )
}

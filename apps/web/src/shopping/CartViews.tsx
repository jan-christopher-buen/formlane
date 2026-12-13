import { useEffect, useRef } from 'react'
import { price } from '../api'
import { updateMetadata } from '../metadata'
import { useShopping, type Quote } from './ShoppingProvider'
import { WishlistButton } from './WishlistButton'
import styles from './Shopping.module.css'
type Line = Quote['data'][number]
function CartItem({ line }: { line: Line }) {
  const { setQuantity, remove } = useShopping()
  return (
    <article className={styles.row}>
      {line.product?.image ? (
        <a
          href={`/products/${line.product.slug}`}
          aria-label={`View ${line.product.name}`}
        >
          <img src={line.product.image.path} alt="" width="400" height="400" />
        </a>
      ) : (
        <div>Image unavailable</div>
      )}
      <div>
        <div className={styles.rowTop}>
          {line.product ? (
            <a href={`/products/${line.product.slug}`}>{line.product.name}</a>
          ) : (
            <span>Unavailable item</span>
          )}
          {line.lineTotal !== undefined && <span>{price(line.lineTotal)}</span>}
        </div>
        {line.product && (
          <p>
            {line.color} / {line.size}
          </p>
        )}
        {line.status !== 'available' && (
          <p className={styles.error}>
            {line.status === 'insufficient'
              ? 'Requested quantity unavailable. Reduce the quantity or remove this item.'
              : 'This item is no longer available.'}
          </p>
        )}
        <div className={styles.quantity}>
          <button
            aria-label={`Decrease quantity for ${line.product?.name ?? 'unavailable item'} ${line.color ?? ''} ${line.size ?? ''}`}
            disabled={line.quantity <= 1}
            onClick={() => setQuantity(line.variantId, line.quantity - 1)}
          >
            −
          </button>
          <span aria-label="Quantity">{line.quantity}</span>
          <button
            aria-label={`Increase quantity for ${line.product?.name ?? 'unavailable item'} ${line.color ?? ''} ${line.size ?? ''}`}
            disabled={line.quantity >= 20}
            onClick={() => setQuantity(line.variantId, line.quantity + 1)}
          >
            +
          </button>
        </div>
        <div className={styles.rowActions}>
          <button
            className={styles.textButton}
            aria-label={`Remove ${line.product?.name ?? 'unavailable item'} ${line.color ?? ''} ${line.size ?? ''} from bag`}
            onClick={() => remove(line.variantId)}
          >
            Remove
          </button>
          {line.product && (
            <WishlistButton slug={line.product.slug} name={line.product.name} />
          )}
        </div>
      </div>
    </article>
  )
}
function CartContent() {
  const { cart, quote, status, retry, remove } = useShopping()
  if (!cart.length)
    return (
      <p className={styles.message}>
        Your shopping bag is empty. <a href="/shop">Continue shopping</a>
      </p>
    )
  if (status === 'error')
    return (
      <div role="alert">
        Unable to check your bag. <button onClick={retry}>Try again</button>
        {cart.map((x) => (
          <p key={x.variantId}>
            <button onClick={() => remove(x.variantId)}>Remove item</button>
          </p>
        ))}
      </div>
    )
  if (status === 'loading' || !quote)
    return <p role="status">Checking your bag…</p>
  return (
    <div aria-live="polite">
      {quote.data.map((line) => (
        <CartItem key={line.variantId} line={line} />
      ))}
    </div>
  )
}
function Subtotal() {
  const { quote, status } = useShopping()
  return (
    <div className={styles.summaryRow}>
      <span>Subtotal</span>
      <span>{status === 'ready' && quote ? price(quote.subtotal) : '—'}</span>
    </div>
  )
}
export function CartPage() {
  useEffect(() => {
    updateMetadata(
      'Shopping bag — Formlane',
      'Review your Formlane shopping bag.',
    )
  }, [])
  const { cart } = useShopping()
  const count = cart.reduce((n, x) => n + x.quantity, 0)
  return (
    <section className={styles.page}>
      <div className={styles.heading}>
        <h1>Shopping bag ({count})</h1>
        <a href="/shop">Continue shopping ↗</a>
      </div>
      <div className={styles.layout}>
        <CartContent />
        <aside className={styles.summary}>
          <h2>Order summary</h2>
          <Subtotal />
          <p>Shipping calculated at checkout.</p>
          <button className={styles.button} disabled>
            Checkout — Coming soon
          </button>
        </aside>
      </div>
    </section>
  )
}
export function CartDrawer() {
  const { cart, drawer, close, restoreFocus } = useShopping()
  const ref = useRef<HTMLDialogElement>(null)
  const count = cart.reduce((n, x) => n + x.quantity, 0)
  useEffect(() => {
    const dialog = ref.current
    if (!dialog || !drawer) return
    const old = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialog.showModal()
    return () => {
      dialog.close()
      document.body.style.overflow = old
      restoreFocus()
    }
  }, [drawer, restoreFocus])
  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby="bag-title"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className={styles.drawer}>
        <div className={styles.drawerHead}>
          <h2 id="bag-title">Shopping bag ({count})</h2>
          <button aria-label="Close shopping bag" onClick={close}>
            ×
          </button>
        </div>
        <div className={styles.drawerItems}>
          <CartContent />
        </div>
        <div className={styles.drawerFoot}>
          <Subtotal />
          <a className={styles.button} href="/cart">
            View bag
          </a>
          <button className={styles.textButton} onClick={close}>
            Continue shopping
          </button>
        </div>
      </div>
    </dialog>
  )
}

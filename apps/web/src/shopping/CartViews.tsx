import { useEffect, useLayoutEffect, useRef } from 'react'
import { price } from '../api'
import { updateMetadata } from '../metadata'
import { useShopping, type Quote } from './ShoppingProvider'
import { WishlistButton } from './WishlistButton'
import { ShoppingImage } from './ShoppingImage'
import type { CartLine } from './state'
import styles from './Shopping.module.css'
type Line = Quote['data'][number]
function CartItem({
  line,
  saved,
  checking,
  onRemove,
}: {
  line: CartLine
  saved?: Line
  checking: boolean
  onRemove: (id: string) => void
}) {
  const { setQuantity } = useShopping()
  const row = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const element = row.current
    return () => {
      if (element?.contains(document.activeElement))
        element.parentElement?.focus()
    }
  }, [])
  const minus = useRef<HTMLButtonElement>(null)
  const plus = useRef<HTMLButtonElement>(null)
  const removeButton = useRef<HTMLButtonElement>(null)
  const plusFocused = useRef(false)
  const product = saved?.product
  const unavailable = saved?.status !== 'available'
  const increaseDisabled = line.quantity >= 20 || unavailable
  useLayoutEffect(() => {
    if (increaseDisabled && plusFocused.current) {
      if (line.quantity > 1) minus.current?.focus()
      else removeButton.current?.focus()
      plusFocused.current = false
    }
  }, [increaseDisabled, line.quantity])
  return (
    <article ref={row} className={styles.row}>
      {product ? (
        <a
          href={`/products/${product.slug}`}
          aria-label={`View ${product.name}`}
        >
          <ShoppingImage
            slug={product.slug}
            image={product.image}
            sizes="(max-width: 700px) 35vw, 220px"
          />
        </a>
      ) : (
        <div className={styles.imageFallback}>Image unavailable</div>
      )}
      <div>
        <div className={styles.rowTop}>
          {product ? (
            <a href={`/products/${product.slug}`}>{product.name}</a>
          ) : (
            <span>Unavailable item ({line.variantId})</span>
          )}
          {!checking && saved?.lineTotal !== undefined && (
            <span>{price(saved.lineTotal)}</span>
          )}
        </div>
        {product && (
          <p>
            {saved?.color} / {saved?.size}
          </p>
        )}
        {!checking && saved?.status !== 'available' && (
          <p className={styles.error}>
            {saved?.status === 'insufficient' && line.quantity > 1
              ? 'Requested quantity unavailable. Reduce the quantity or remove this item.'
              : 'This item is unavailable. Remove it or try again later.'}{' '}
            This item is excluded from the subtotal.
          </p>
        )}
        <div className={styles.quantity}>
          <button
            ref={minus}
            aria-label={`Decrease quantity for ${product?.name ?? line.variantId} ${saved?.color ?? ''} ${saved?.size ?? ''}`}
            disabled={line.quantity <= 1}
            onClick={() => {
              if (line.quantity === 2) {
                if (increaseDisabled) removeButton.current?.focus()
                else plus.current?.focus()
              }
              setQuantity(line.variantId, line.quantity - 1)
            }}
          >
            −
          </button>
          <span aria-label="Quantity">{line.quantity}</span>
          <button
            ref={plus}
            onFocus={() => {
              plusFocused.current = true
            }}
            onBlur={() => {
              plusFocused.current = false
            }}
            aria-label={`Increase quantity for ${product?.name ?? line.variantId} ${saved?.color ?? ''} ${saved?.size ?? ''}`}
            disabled={increaseDisabled}
            onClick={() => {
              if (line.quantity === 19) minus.current?.focus()
              setQuantity(line.variantId, line.quantity + 1)
            }}
          >
            +
          </button>
        </div>
        <div className={styles.rowActions}>
          <button
            ref={removeButton}
            className={styles.textButton}
            aria-label={`Remove ${product?.name ?? line.variantId} ${saved?.color ?? ''} ${saved?.size ?? ''} from bag`}
            onClick={() => onRemove(line.variantId)}
          >
            Remove
          </button>
          {product && (
            <WishlistButton slug={product.slug} name={product.name} />
          )}
        </div>
      </div>
    </article>
  )
}
function CartContent() {
  const { cart, quote, status, retry, remove } = useShopping()
  const container = useRef<HTMLDivElement>(null)
  const removeItem = (id: string) => {
    container.current?.focus()
    remove(id)
  }
  return (
    <div ref={container} tabIndex={-1}>
      {status === 'loading' && cart.length > 0 && (
        <p role="status">Checking your bag…</p>
      )}
      {status === 'error' && (
        <p role="alert">
          Unable to check your bag. Prices are not confirmed.{' '}
          <button onClick={retry}>Try again</button>
        </p>
      )}
      {!cart.length ? (
        <p className={styles.message}>
          Your shopping bag is empty. <a href="/shop">Continue shopping</a>
        </p>
      ) : (
        cart.map((line) => (
          <CartItem
            key={line.variantId}
            line={line}
            saved={quote?.data.find((x) => x.variantId === line.variantId)}
            checking={status !== 'ready'}
            onRemove={removeItem}
          />
        ))
      )}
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
          <a className={styles.button} href="/checkout">
            Checkout
          </a>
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
          <a className={styles.button} href="/checkout">
            Checkout
          </a>
          <button className={styles.textButton} onClick={close}>
            Continue shopping
          </button>
        </div>
      </div>
    </dialog>
  )
}

import { price } from '../api'
import type { Summary } from './types'
import styles from './Checkout.module.css'
export function OrderSummary({
  summary,
  children,
}: {
  summary: Summary
  children?: React.ReactNode
}) {
  return (
    <aside className={styles.summary} aria-label="Order summary">
      <details className={styles.mobileSummary}>
        <summary>Order summary · {price(summary.total)}</summary>
        <SummaryContent summary={summary} />
      </details>
      <div className={styles.desktopSummary}>
        <h2>Order summary</h2>
        <SummaryContent summary={summary} />
      </div>
      {children}
    </aside>
  )
}
function SummaryContent({ summary }: { summary: Summary }) {
  return (
    <>
      <div className={styles.items}>
        {summary.items.map((x) => (
          <div className={styles.item} key={x.variantId}>
            {x.imagePath ? (
              <img
                src={x.imagePath}
                alt={x.imageAlt ?? ''}
                width="150"
                height="150"
              />
            ) : (
              <div className={styles.placeholder} />
            )}
            <div>
              <strong>{x.productName}</strong>
              <p>
                {x.color} / {x.size} · Qty {x.quantity}
              </p>
            </div>
            <span>{price(x.lineTotal)}</span>
          </div>
        ))}
      </div>
      <div className={styles.line}>
        <span>Subtotal</span>
        <span>{price(summary.subtotal)}</span>
      </div>
      <div className={styles.line}>
        <span>Delivery</span>
        <span>{summary.shipping ? price(summary.shipping) : 'Free'}</span>
      </div>
      {summary.discountCode && (
        <div className={styles.line}>
          <span>{summary.discountCode}</span>
          <span>−{price(summary.discountAmount)}</span>
        </div>
      )}
      <div className={styles.total}>
        <strong>Total</strong>
        <strong>{price(summary.total)}</strong>
      </div>
    </>
  )
}

import { useEffect, useState } from 'react'
import { useAuth } from '../auth/AuthProvider'
import { CheckoutHeader } from './CheckoutPage'
import { OrderSummary } from './OrderSummary'
import { orderSchema } from './types'
import { z } from 'zod'
import styles from './Checkout.module.css'
export function Confirmation({ reference }: { reference: string }) {
  const { customer, authenticatedFetch } = useAuth()
  const [order, setOrder] = useState<z.infer<typeof orderSchema> | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!customer) return
    const controller = new AbortController()
    setOrder(null)
    setError('')
    void authenticatedFetch(
      `/api/auth/orders/${reference}`,
      {
        cache: 'no-store',
        signal: controller.signal,
        headers: { 'X-Formlane-Account': customer.id },
      },
      customer.id,
    )
      .then(async (response) => {
        if (!response.ok) throw new Error('Order unavailable.')
        return orderSchema.parse(await response.json())
      })
      .then((result) => {
        if (!controller.signal.aborted) setOrder(result)
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('Could not load this order.')
      })
    return () => controller.abort()
  }, [customer, authenticatedFetch, reference, attempt])
  return (
    <>
      <CheckoutHeader />
      <main className={styles.page} id="main">
        {error ? (
          <p role="alert">
            {error}{' '}
            <button onClick={() => setAttempt((n) => n + 1)}>Try again</button>
          </p>
        ) : !order ? (
          <p role="status">Loading your order…</p>
        ) : (
          <div className={styles.layout}>
            <section className={styles.main}>
              <div aria-hidden="true" style={{ fontSize: '4rem' }}>
                {order.status === 'CANCELLED' ? '×' : '✓'}
              </div>
              <h1>
                {order.status === 'CANCELLED'
                  ? 'Order cancelled'
                  : order.status === 'DELIVERED'
                    ? 'Order delivered'
                    : order.status === 'SHIPPED'
                      ? 'Order shipped'
                      : order.status === 'PREPARING'
                        ? 'Order preparing'
                        : 'Order confirmed'}
              </h1>
              <h2>
                {order.status === 'CANCELLED'
                  ? 'This order has been cancelled.'
                  : `Thank you, ${customer?.firstName}.`}
              </h2>
              <p>Order {order.reference} · Sandbox order</p>
              <p>No real payment was taken.</p>
              <div className={styles.status} aria-label="Order status">
                {order.status === 'CANCELLED' ? (
                  <strong>Cancelled</strong>
                ) : (
                  ['CONFIRMED', 'PREPARING', 'SHIPPED', 'DELIVERED'].map(
                    (status) => (
                      <span
                        key={status}
                        aria-current={
                          order.status === status ? 'step' : undefined
                        }
                      >
                        {status[0] + status.slice(1).toLowerCase()}
                      </span>
                    ),
                  )
                )}
              </div>
              <div className={styles.reviewRow}>
                <h2>Delivery address</h2>
                <p>
                  {order.street}, {order.barangay}, {order.city}, {order.region}{' '}
                  {order.postalCode}
                </p>
              </div>
              <a className={styles.button} href="/account/orders">
                View my orders
              </a>{' '}
              <a href="/shop">Continue shopping</a>
            </section>
            <OrderSummary summary={order} />
          </div>
        )}
      </main>
    </>
  )
}

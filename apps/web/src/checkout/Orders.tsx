import { useEffect, useState } from 'react'
import { z } from 'zod'
import { useAuth } from '../auth/AuthProvider'
import { price } from '../api'
import { orderSchema } from './types'
import { OrderSummary } from './OrderSummary'
import styles from './Checkout.module.css'

const detailSchema = orderSchema.extend({ createdAt: z.string() })
const historySchema = z.object({
  data: z.array(
    z.object({
      reference: z.string(),
      status: z.string(),
      createdAt: z.string(),
      total: z.number(),
      items: z.array(
        z.object({
          variantId: z.string(),
          imagePath: z.string().nullable(),
          imageAlt: z.string().nullable(),
          quantity: z.number(),
        }),
      ),
    }),
  ),
  pagination: z.object({
    page: z.number(),
    totalPages: z.number(),
    total: z.number(),
  }),
})
const date = (value: string) =>
  new Intl.DateTimeFormat('en-PH', {
    dateStyle: 'medium',
    timeZone: 'Asia/Manila',
  }).format(new Date(value))
const name = (value: string) => value[0] + value.slice(1).toLowerCase()
export function Orders({ reference }: { reference?: string }) {
  const { customer, authenticatedFetch } = useAuth()
  const pageInput = Number(
    new URLSearchParams(window.location.search).get('page') || 1,
  )
  const page =
    Number.isInteger(pageInput) && pageInput > 0 && pageInput <= 10000
      ? pageInput
      : 1
  const [data, setData] = useState<z.infer<typeof historySchema> | null>(null)
  const [order, setOrder] = useState<z.infer<typeof detailSchema> | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!customer) return
    const controller = new AbortController()
    setError('')
    setData(null)
    setOrder(null)
    const path = reference
      ? `/api/auth/orders/${reference}`
      : `/api/auth/orders?page=${page}&limit=10`
    void authenticatedFetch(
      path,
      {
        cache: 'no-store',
        signal: controller.signal,
        headers: { 'X-Formlane-Account': customer.id },
      },
      customer.id,
    )
      .then(async (response) => {
        if (!response.ok) throw new Error()
        return response.json()
      })
      .then((value) => {
        if (controller.signal.aborted) return
        if (reference) setOrder(detailSchema.parse(value))
        else setData(historySchema.parse(value))
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('Could not load your orders.')
      })
    return () => controller.abort()
  }, [customer, authenticatedFetch, page, reference, attempt])
  return (
    <section className={styles.page}>
      <div className={styles.main}>
        <h1>{reference ? 'Order details' : 'My orders'}</h1>
        {error ? (
          <p role="alert">
            {error}{' '}
            <button onClick={() => setAttempt((x) => x + 1)}>Try again</button>
          </p>
        ) : !data && !order ? (
          <p role="status">Loading your orders…</p>
        ) : data ? (
          <>
            {data.data.length === 0 ? (
              <p>
                No orders on this page. <a href="/shop">Continue shopping</a>
              </p>
            ) : (
              data.data.map((entry) => (
                <article className={styles.orderCard} key={entry.reference}>
                  <div>
                    <h2>Order {entry.reference}</h2>
                    <p>
                      {date(entry.createdAt)} · {name(entry.status)}
                    </p>
                    <p>
                      {entry.items.reduce(
                        (total, item) => total + item.quantity,
                        0,
                      )}{' '}
                      items · {price(entry.total)}
                    </p>
                    <a href={`/account/orders/${entry.reference}`}>
                      View order
                    </a>
                  </div>
                  <div className={styles.previews}>
                    {entry.items.map(
                      (item) =>
                        item.imagePath && (
                          <img
                            key={item.variantId}
                            src={item.imagePath}
                            alt={item.imageAlt ?? ''}
                            width="100"
                            height="100"
                          />
                        ),
                    )}
                  </div>
                </article>
              ))
            )}
            <nav className={styles.orderPages} aria-label="Order pages">
              {page > 1 && (
                <a href={`/account/orders?page=${page - 1}`}>Previous</a>
              )}
              <span>
                Page {page} of {Math.max(1, data.pagination.totalPages)}
              </span>
              {page < data.pagination.totalPages && (
                <a href={`/account/orders?page=${page + 1}`}>Next</a>
              )}
            </nav>
          </>
        ) : (
          order && (
            <>
              <p>
                <a href="/account/orders">← My orders</a>
              </p>
              <div className={styles.layout}>
                <div>
                  <h2>Order {order.reference}</h2>
                  <p>
                    {date(order.createdAt)} · {name(order.status)}
                  </p>
                  <p>
                    Sandbox payment:{' '}
                    {order.paymentStatus === 'SIMULATED'
                      ? 'simulated; no real payment taken'
                      : order.paymentStatus}
                  </p>
                  <h2>Delivery address</h2>
                  <p>
                    {order.fullName}
                    <br />
                    {order.street}
                    <br />
                    {order.barangay}, {order.city}
                    <br />
                    {order.region} {order.postalCode}
                    <br />
                    {order.mobile}
                    <br />
                    {order.email}
                  </p>
                  <h2>Order timeline</h2>
                  <ol>
                    {order.history.map((event, index) => (
                      <li key={`${event.status}-${event.createdAt}-${index}`}>
                        {name(event.status)} · {date(event.createdAt)}
                      </li>
                    ))}
                  </ol>
                </div>
                <OrderSummary summary={order} />
              </div>
            </>
          )
        )}
      </div>
    </section>
  )
}

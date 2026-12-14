import {
  Fragment,
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from 'react'
import { z } from 'zod'
import { RequestError, useAuth } from '../auth/AuthProvider'
import {
  CART_KEY,
  WISHLIST_KEY,
  cartSchema,
  wishlistSchema,
  loadStored,
} from '../shopping/state'
import { OrderSummary } from './OrderSummary'
import { addressErrors, emptyAddress, quoteSchema, type Address } from './types'
import styles from './Checkout.module.css'

const recoverySchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('missing') }),
  z.object({
    status: z.literal('completed'),
    reference: z.string().regex(/^FL-[A-F0-9]{24}$/),
  }),
])
const abandonmentSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('abandoned') }),
  z.object({
    status: z.literal('completed'),
    reference: z.string().regex(/^FL-[A-F0-9]{24}$/),
  }),
])
const keyFor = (id: string) => `formlane.checkout.pending.v1.${id}`
const fields: {
  key: keyof Address
  label: string
  autoComplete: string
  full?: boolean
}[] = [
  { key: 'fullName', label: 'Full name', autoComplete: 'name', full: true },
  {
    key: 'street',
    label: 'Street address',
    autoComplete: 'address-line1',
    full: true,
  },
  {
    key: 'barangay',
    label: 'Barangay',
    autoComplete: 'address-line2',
    full: true,
  },
  {
    key: 'city',
    label: 'City or municipality',
    autoComplete: 'address-level2',
  },
  {
    key: 'region',
    label: 'Province or region',
    autoComplete: 'address-level1',
  },
  { key: 'postalCode', label: 'Postal code', autoComplete: 'postal-code' },
  { key: 'mobile', label: 'Mobile', autoComplete: 'tel' },
]
export function CheckoutHeader() {
  return (
    <header className={styles.header}>
      <a className={styles.logo} href="/">
        FORMLANE
      </a>
      <span className={styles.sandbox}>
        <svg
          aria-hidden="true"
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
        >
          <rect x="4" y="10" width="16" height="11" rx="1" />
          <path d="M8 10V7a4 4 0 0 1 8 0v3" />
        </svg>{' '}
        Sandbox checkout
      </span>
    </header>
  )
}
export function CheckoutPage() {
  const { customer, request } = useAuth()
  const [address, setAddress] = useState<Address>(emptyAddress)
  const [errors, setErrors] = useState<Partial<Record<keyof Address, string>>>(
    {},
  )
  const [step, setStep] = useState<'delivery' | 'review'>('delivery')
  const [quote, setQuote] = useState<z.infer<typeof quoteSchema> | null>(null)
  const [code, setCode] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState<string | null>(null)
  const [needsDeviceReview, setNeedsDeviceReview] = useState(
    () =>
      loadStored(CART_KEY, cartSchema, []).length > 0 ||
      loadStored(WISHLIST_KEY, wishlistSchema, []).length > 0,
  )
  const alert = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const generation = useRef(0)
  const inFlight = useRef(false)
  const lastRequest = useRef<{
    key: string
    version: number
    quoteHash: string
    discountCode: string | null
    address: Address
  } | null>(null)
  const mounted = useRef(true)
  const refresh = useCallback(
    async (discountCode: string | null) => {
      if (!customer) return
      const n = ++generation.current
      setLoading(true)
      setError('')
      try {
        const result = quoteSchema.parse(
          await request(
            '/checkout/preview',
            { discountCode },
            'POST',
            customer.id,
          ),
        )
        if (mounted.current && n === generation.current) {
          setQuote(result)
          setCode(result.discountCode ?? '')
        }
      } catch (e) {
        if (mounted.current && n === generation.current) {
          setError(e instanceof Error ? e.message : 'Could not load checkout.')
        }
      } finally {
        if (mounted.current && n === generation.current) setLoading(false)
      }
    },
    [customer, request],
  )
  const checkRecovery = useCallback(
    async (key: string) => {
      if (!customer) return
      setBusy(true)
      setError('')
      try {
        const result = recoverySchema.parse(
          await request('/checkout/recovery', { key }, 'POST', customer.id),
        )
        if (!mounted.current) return
        if (result.status === 'completed') {
          if (localStorage.getItem(keyFor(customer.id)) === key)
            localStorage.removeItem(keyFor(customer.id))
          window.location.assign(`/checkout/confirmation/${result.reference}`)
        } else
          setError(
            'No completed order was found yet. Check again before starting another order.',
          )
      } catch (e) {
        if (mounted.current)
          setError(
            e instanceof Error
              ? e.message
              : 'Could not check the earlier order.',
          )
      } finally {
        if (mounted.current) setBusy(false)
      }
    },
    [customer, request],
  )
  useEffect(() => {
    mounted.current = true
    if (customer) {
      try {
        const saved = localStorage.getItem(keyFor(customer.id))
        if (saved) {
          setPending(saved)
          void checkRecovery(saved)
        } else void refresh(null)
      } catch {
        setError(
          'Browser storage is unavailable. Checkout cannot safely recover an interrupted order.',
        )
        setLoading(false)
      }
    }
    return () => {
      mounted.current = false
      generation.current++
    }
  }, [customer, checkRecovery, refresh])
  useEffect(() => {
    if (error) alert.current?.focus()
  }, [error])
  useEffect(() => {
    const onHistory = (event: PopStateEvent) => {
      if (event.state?.checkoutStep === 'review') {
        const next = addressErrors(address)
        if (Object.keys(next).length) {
          setErrors(next)
          setError('Check the highlighted delivery details.')
          window.history.replaceState(
            { checkoutStep: 'delivery' },
            '',
            '/checkout',
          )
          setStep('delivery')
          return
        }
        setError('')
        setStep('review')
      } else setStep('delivery')
    }
    window.addEventListener('popstate', onHistory)
    return () => window.removeEventListener('popstate', onHistory)
  }, [address])
  useEffect(() => {
    heading.current?.focus()
  }, [step])
  if (!customer) return null
  function review(e: FormEvent) {
    e.preventDefault()
    const next = addressErrors(address)
    setErrors(next)
    if (Object.keys(next).length) {
      setError('Check the highlighted delivery details.')
      return
    }
    setError('')
    window.history.pushState({ checkoutStep: 'review' }, '', '/checkout')
    setStep('review')
    window.scrollTo(0, 0)
  }
  function goDelivery() {
    window.history.replaceState({ checkoutStep: 'delivery' }, '', '/checkout')
    setStep('delivery')
  }
  async function submit() {
    const next = addressErrors(address)
    if (Object.keys(next).length) {
      setErrors(next)
      setError('Check the highlighted delivery details.')
      goDelivery()
      return
    }
    if (!quote || inFlight.current || !customer) return
    inFlight.current = true
    setBusy(true)
    setError('')
    try {
      let body = lastRequest.current
      if (!body) {
        if (localStorage.getItem(keyFor(customer.id)))
          throw new Error('An earlier order needs to be checked first.')
        body = {
          key: crypto.randomUUID(),
          version: quote.version,
          quoteHash: quote.quoteHash,
          discountCode: quote.discountCode,
          address,
        }
        localStorage.setItem(keyFor(customer.id), body.key)
        if (localStorage.getItem(keyFor(customer.id)) !== body.key)
          throw new Error('Could not save the recovery key.')
        lastRequest.current = body
        setPending(body.key)
      }
      const result = z
        .object({ reference: z.string().regex(/^FL-[A-F0-9]{24}$/) })
        .parse(await request('/checkout/orders', body, 'POST', customer.id))
      if (!mounted.current) return
      if (localStorage.getItem(keyFor(customer.id)) === body.key)
        localStorage.removeItem(keyFor(customer.id))
      try {
        localStorage.setItem(
          'formlane.account-shopping.changed',
          crypto.randomUUID(),
        )
      } catch {
        /* Navigation reloads account shopping. */
      }
      window.location.assign(`/checkout/confirmation/${result.reference}`)
    } catch (e) {
      if (
        mounted.current &&
        e instanceof RequestError &&
        e.status === 409 &&
        [
          'CART_EMPTY',
          'ITEM_UNAVAILABLE',
          'DISCOUNT_UNAVAILABLE',
          'TOTAL_LIMIT',
          'CHECKOUT_STALE',
          'ORDER_ABANDONED',
        ].includes(e.code ?? '')
      ) {
        if (
          localStorage.getItem(keyFor(customer.id)) !== lastRequest.current?.key
        ) {
          setError('The saved order attempt changed. Reload checkout.')
          return
        }
        localStorage.removeItem(keyFor(customer.id))
        lastRequest.current = null
        setPending(null)
        setStep('delivery')
        setQuote(null)
        await refresh(quote.discountCode)
        setError(`${e.message} Review your order again.`)
      } else if (mounted.current)
        setError(
          e instanceof Error
            ? `${e.message} Check the earlier order before trying again.`
            : 'Order status is unknown. Check the earlier order before trying again.',
        )
    } finally {
      inFlight.current = false
      if (mounted.current) setBusy(false)
    }
  }
  async function abandon() {
    if (!customer || !pending || inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError('')
    try {
      const result = abandonmentSchema.parse(
        await request(
          '/checkout/abandon',
          { key: pending },
          'POST',
          customer.id,
        ),
      )
      if (!mounted.current) return
      if (result.status === 'completed') {
        if (localStorage.getItem(keyFor(customer.id)) === pending)
          localStorage.removeItem(keyFor(customer.id))
        window.location.assign(`/checkout/confirmation/${result.reference}`)
        return
      }
      if (localStorage.getItem(keyFor(customer.id)) !== pending)
        throw new Error('The saved order attempt changed. Reload checkout.')
      localStorage.removeItem(keyFor(customer.id))
      lastRequest.current = null
      setPending(null)
      setStep('delivery')
      await refresh(null)
    } catch (e) {
      if (mounted.current)
        setError(
          e instanceof Error
            ? e.message
            : 'Could not cancel the earlier attempt. Try again.',
        )
    } finally {
      inFlight.current = false
      if (mounted.current) setBusy(false)
    }
  }
  return (
    <>
      <CheckoutHeader />
      <main className={styles.page} id="main">
        <nav className={styles.steps} aria-label="Checkout steps">
          <span className={step === 'delivery' ? styles.current : ''}>
            1 Delivery
          </span>
          <span className={step === 'review' ? styles.current : ''}>
            2 Review
          </span>
          <span>3 Confirmation</span>
        </nav>
        {error && (
          <div ref={alert} role="alert" tabIndex={-1} className={styles.error}>
            {error}
          </div>
        )}
        {pending && (
          <section aria-label="Earlier order">
            <p>
              An order submission may still be processing. Your delivery details
              are not stored on this device.
            </p>
            <button disabled={busy} onClick={() => void checkRecovery(pending)}>
              Check earlier order
            </button>
            <button disabled={busy} onClick={() => void abandon()}>
              Cancel earlier attempt
            </button>
            {lastRequest.current && (
              <button disabled={busy} onClick={() => void submit()}>
                Retry same order
              </button>
            )}
          </section>
        )}
        {needsDeviceReview && !pending && (
          <section>
            <p>
              You have items on this device. Review them before checkout, or
              continue with your account bag only.
            </p>
            <a href="/review-bag?returnTo=%2Fcheckout">Review device items</a>{' '}
            <button onClick={() => setNeedsDeviceReview(false)}>
              Continue with account bag
            </button>
          </section>
        )}
        {!pending && !needsDeviceReview && loading && (
          <p role="status">Loading your order summary…</p>
        )}
        {!pending && !needsDeviceReview && !loading && !quote && (
          <p>
            Checkout is unavailable.{' '}
            <button onClick={() => void refresh(null)}>Try again</button>{' '}
            <a href="/cart">Back to bag</a>
          </p>
        )}
        {!pending && !needsDeviceReview && quote && (
          <div className={styles.layout}>
            <section className={styles.main}>
              {step === 'delivery' ? (
                <>
                  <h1 ref={heading} tabIndex={-1}>
                    Checkout
                  </h1>
                  <form onSubmit={review} noValidate>
                    <h2>Contact</h2>
                    <div className={styles.fields}>
                      {fields.map((field, index) => (
                        <Fragment key={field.key}>
                          <div
                            className={`${styles.field} ${field.full ? styles.full : ''}`}
                          >
                            <label htmlFor={field.key}>{field.label}</label>
                            <input
                              id={field.key}
                              autoComplete={field.autoComplete}
                              type={field.key === 'mobile' ? 'tel' : 'text'}
                              inputMode={
                                field.key === 'postalCode'
                                  ? 'numeric'
                                  : undefined
                              }
                              value={address[field.key]}
                              onChange={(e) => {
                                setAddress((old) => ({
                                  ...old,
                                  [field.key]: e.target.value,
                                }))
                                setErrors((old) => ({
                                  ...old,
                                  [field.key]: undefined,
                                }))
                              }}
                              aria-invalid={!!errors[field.key]}
                              aria-describedby={
                                errors[field.key]
                                  ? `${field.key}-error`
                                  : undefined
                              }
                            />
                            {errors[field.key] && (
                              <span
                                id={`${field.key}-error`}
                                className={styles.error}
                              >
                                {errors[field.key]}
                              </span>
                            )}
                          </div>
                          {index === 0 && (
                            <>
                              <div className={`${styles.field} ${styles.full}`}>
                                <label htmlFor="email">Email address</label>
                                <input
                                  id="email"
                                  type="email"
                                  autoComplete="email"
                                  value={customer.email}
                                  readOnly
                                />
                              </div>
                              <h2 className={styles.full}>Delivery address</h2>
                            </>
                          )}
                        </Fragment>
                      ))}
                    </div>
                    <div className={styles.actions}>
                      <button className={styles.button} disabled={loading}>
                        Review order
                      </button>
                      <a href="/cart">Back to bag</a>
                    </div>
                  </form>
                </>
              ) : (
                <>
                  <h1 ref={heading} tabIndex={-1}>
                    Review order
                  </h1>
                  <p>EVERYDAY FORMS.</p>
                  <div className={styles.reviewRow}>
                    <h2>Contact</h2>
                    <p>
                      {address.fullName}
                      <br />
                      {customer.email}
                    </p>
                    <button
                      className={styles.secondary}
                      aria-label="Edit contact"
                      onClick={goDelivery}
                    >
                      Edit
                    </button>
                  </div>
                  <div className={styles.reviewRow}>
                    <h2>Delivery address</h2>
                    <p>
                      {address.street}, {address.barangay}
                      <br />
                      {address.city}, {address.region} {address.postalCode}
                      <br />
                      {address.mobile}
                    </p>
                    <button
                      className={styles.secondary}
                      aria-label="Edit delivery address"
                      onClick={goDelivery}
                    >
                      Edit
                    </button>
                  </div>
                  <div className={styles.reviewRow}>
                    <h2>Delivery method</h2>
                    <p>Standard delivery</p>
                  </div>
                  <div className={styles.reviewRow}>
                    <h2>Payment</h2>
                    <p>
                      Sandbox payment
                      <br />
                      No real payment will be taken.
                    </p>
                  </div>
                  <div className={styles.actions}>
                    <button
                      className={styles.button}
                      disabled={busy}
                      onClick={() => void submit()}
                    >
                      {busy ? 'Placing order…' : 'Place test order'}
                    </button>
                    <button className={styles.secondary} onClick={goDelivery}>
                      Back to delivery
                    </button>
                  </div>
                </>
              )}
            </section>
            <OrderSummary summary={quote}>
              {step === 'delivery' ? (
                <div className={styles.discount}>
                  <label htmlFor="discount">Discount code</label>
                  <div>
                    <input
                      id="discount"
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                    />
                    <button
                      disabled={loading}
                      onClick={() => void refresh(code.trim() || null)}
                    >
                      Apply
                    </button>
                  </div>
                  {quote.discountCode && (
                    <button onClick={() => void refresh(null)}>
                      Remove discount
                    </button>
                  )}
                </div>
              ) : null}
            </OrderSummary>
          </div>
        )}
      </main>
    </>
  )
}

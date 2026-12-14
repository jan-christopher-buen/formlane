import { useEffect, useRef, useState, type FormEvent } from 'react'
import { updateMetadata } from '../metadata'
import { useAuth, notifyAuthChange } from './AuthProvider'
import {
  CART_KEY,
  WISHLIST_KEY,
  cartSchema,
  wishlistSchema,
  loadStored,
} from '../shopping/state'
import styles from './Auth.module.css'

type Mode =
  | 'sign-in'
  | 'create-account'
  | 'verify-email'
  | 'forgot-password'
  | 'resend-verification'
  | 'reset-password'
function safeReturn() {
  let saved: string | null = null
  try {
    saved = sessionStorage.getItem('formlane.auth.returnTo')
  } catch {
    /* Continue without a saved destination. */
  }
  const raw =
    new URLSearchParams(window.location.search).get('returnTo') || saved
  if (
    !raw ||
    !raw.startsWith('/') ||
    raw.startsWith('//') ||
    raw.includes('\\') ||
    [...raw].some((character) => character.charCodeAt(0) < 32) ||
    /^\/(?:api|sign-in|create-account)(?:\/|\?|$)/.test(raw)
  )
    return '/account'
  return raw
}
function pendingGuest() {
  return (
    loadStored(CART_KEY, cartSchema, []).length > 0 ||
    loadStored(WISHLIST_KEY, wishlistSchema, []).length > 0
  )
}
function Password({
  name,
  label,
  autoComplete,
}: {
  name: string
  label: string
  autoComplete: string
}) {
  const [visible, setVisible] = useState(false)
  return (
    <div className={styles.field}>
      <label htmlFor={name}>{label}</label>
      <span className={styles.password}>
        <input
          id={name}
          name={name}
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          required
          maxLength={1024}
        />
        <button
          type="button"
          onClick={() => setVisible((x) => !x)}
          aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`}
          aria-pressed={visible}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z" />
            <circle cx="12" cy="12" r="2.5" />
            {visible && <path d="M4 4l16 16" />}
          </svg>
        </button>
      </span>
    </div>
  )
}
export function AuthPage({ mode }: { mode: Mode }) {
  const auth = useAuth()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const alert = useRef<HTMLParagraphElement>(null)
  const [token] = useState(() => {
    if (mode !== 'verify-email' && mode !== 'reset-password') return ''
    return new URLSearchParams(window.location.hash.slice(1)).get('token') || ''
  })
  useEffect(() => {
    if (mode === 'verify-email' || mode === 'reset-password')
      history.replaceState(
        history.state,
        '',
        window.location.pathname + window.location.search,
      )
  }, [mode])
  const title =
    mode === 'sign-in'
      ? 'Sign in'
      : mode === 'create-account'
        ? 'Create account'
        : mode === 'verify-email'
          ? 'Verify email'
          : mode === 'forgot-password'
            ? 'Forgot password'
            : mode === 'resend-verification'
              ? 'Resend verification'
              : 'Reset password'
  useEffect(
    () =>
      updateMetadata(`${title} — Formlane`, 'Customer account at Formlane.'),
    [title],
  )
  useEffect(() => {
    if (error) alert.current?.focus()
  }, [error])
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      if (mode === 'sign-in') {
        await auth.request('/login', {
          email: form.get('email'),
          password: form.get('password'),
        })
        const customer = await auth.refresh()
        if (!customer)
          throw new Error('Could not confirm your session. Please try again.')
        notifyAuthChange()
        const destination = safeReturn()
        try {
          sessionStorage.removeItem('formlane.auth.returnTo')
        } catch {
          /* Navigation still works. */
        }
        window.location.assign(
          pendingGuest()
            ? `/review-bag?returnTo=${encodeURIComponent(destination)}`
            : destination,
        )
        return
      }
      if (mode === 'create-account') {
        try {
          sessionStorage.setItem('formlane.auth.returnTo', safeReturn())
        } catch {
          /* Continue without persistence. */
        }
        await auth.request('/register', {
          firstName: form.get('firstName'),
          email: form.get('email'),
          password: form.get('password'),
        })
      }
      if (mode === 'forgot-password' || mode === 'resend-verification')
        await auth.request(`/${mode}`, { email: form.get('email') })
      if (mode === 'verify-email')
        await auth.request('/verify-email', {
          token,
          password: form.get('password'),
        })
      if (mode === 'reset-password')
        await auth.request('/reset-password', {
          token,
          password: form.get('password'),
        })
      setMessage(
        mode === 'create-account'
          ? 'If the address is eligible, check your email for a verification link. You will need your chosen password to finish registration.'
          : mode === 'forgot-password'
            ? 'If the address is eligible, password reset instructions will be sent.'
            : mode === 'resend-verification'
              ? 'If the address is eligible, a new verification link will be sent.'
              : mode === 'verify-email'
                ? 'Your email is verified. You can now sign in.'
                : 'Your password was reset. Please sign in.',
      )
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : 'Something went wrong. Please try again.',
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className={styles.layout}>
      <img
        className={styles.photo}
        src="/images/editorial/hero-desktop.webp"
        alt=""
        width="1600"
        height="582"
      />
      <div className={styles.content}>
        <h1>{title}</h1>
        <p className={styles.intro}>
          {mode === 'sign-in'
            ? 'Access your wishlist and shopping bag.'
            : mode === 'create-account'
              ? 'Save your wishlist and shopping bag across devices.'
              : mode === 'verify-email'
                ? 'Enter the password you chose to complete verification.'
                : mode === 'forgot-password'
                  ? 'We’ll send a reset link if your address is eligible.'
                  : mode === 'resend-verification'
                    ? 'We’ll send a new verification link if your address is eligible.'
                    : 'Choose a new password for your account.'}
        </p>
        {message ? (
          <div role="status">
            <p>{message}</p>
            <a
              className={styles.link}
              href={`/sign-in?returnTo=${encodeURIComponent(safeReturn())}`}
            >
              Sign in
            </a>
          </div>
        ) : (
          <form onSubmit={submit} className={styles.form}>
            {error && (
              <p
                className={styles.error}
                role="alert"
                tabIndex={-1}
                ref={alert}
              >
                {error}
              </p>
            )}
            {(mode === 'verify-email' || mode === 'reset-password') &&
            !token ? (
              <p role="alert">
                This link is missing its token. Request a new link.
              </p>
            ) : (
              <>
                {mode === 'create-account' && (
                  <label className={styles.field}>
                    First name
                    <input
                      name="firstName"
                      autoComplete="given-name"
                      required
                      maxLength={80}
                    />
                  </label>
                )}
                {(mode === 'sign-in' ||
                  mode === 'create-account' ||
                  mode === 'forgot-password' ||
                  mode === 'resend-verification') && (
                  <label className={styles.field}>
                    Email address
                    <input
                      name="email"
                      type="email"
                      autoComplete="email"
                      required
                      maxLength={254}
                    />
                  </label>
                )}
                {mode !== 'forgot-password' &&
                  mode !== 'resend-verification' && (
                    <Password
                      name="password"
                      label="Password"
                      autoComplete={
                        mode === 'sign-in' ? 'current-password' : 'new-password'
                      }
                    />
                  )}
                {mode !== 'sign-in' &&
                  mode !== 'forgot-password' &&
                  mode !== 'resend-verification' && (
                    <p className={styles.help}>
                      Use at least 15 characters. Spaces and Unicode characters
                      are welcome.
                    </p>
                  )}
                {mode === 'sign-in' && (
                  <a className={styles.link} href="/forgot-password">
                    Forgot password?
                  </a>
                )}
                <button className={styles.primary} disabled={busy}>
                  {busy ? 'Please wait…' : title}
                </button>
              </>
            )}
          </form>
        )}
        {mode === 'sign-in' && (
          <div className={styles.separator}>
            <h2>New to Formlane?</h2>
            <p>
              <a className={styles.link} href="/resend-verification">
                Resend verification email
              </a>
            </p>
            <a
              className={styles.secondary}
              href={`/create-account?returnTo=${encodeURIComponent(safeReturn())}`}
            >
              Create account
            </a>
          </div>
        )}
        {mode === 'create-account' && (
          <p className={styles.separator}>
            Already have an account?{' '}
            <a
              className={styles.link}
              href={`/sign-in?returnTo=${encodeURIComponent(safeReturn())}`}
            >
              Sign in
            </a>
          </p>
        )}
      </div>
    </section>
  )
}
export function AccountPage({ security = false }: { security?: boolean }) {
  const { customer, request, logout } = useAuth()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  if (!customer) return null
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      if (security) {
        await request('/change-password', {
          currentPassword: form.get('currentPassword'),
          password: form.get('password'),
        })
        await logout()
        window.location.assign('/sign-in')
      } else {
        await request('/profile', { firstName: form.get('firstName') }, 'PATCH')
        window.location.reload()
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Please try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className={styles.account}>
      <h1>{security ? 'Account security' : `Hello, ${customer.firstName}.`}</h1>
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      {message && <p role="status">{message}</p>}
      {security ? (
        <form className={styles.form} onSubmit={submit}>
          <Password
            name="currentPassword"
            label="Current password"
            autoComplete="current-password"
          />
          <Password
            name="password"
            label="New password"
            autoComplete="new-password"
          />
          <p className={styles.help}>Use at least 15 characters.</p>
          <button className={styles.primary} disabled={busy}>
            Change password
          </button>
        </form>
      ) : (
        <>
          <p>Verified email: {customer.email}</p>
          <form className={styles.form} onSubmit={submit}>
            <label className={styles.field}>
              First name
              <input
                name="firstName"
                defaultValue={customer.firstName}
                autoComplete="given-name"
                required
                maxLength={80}
              />
            </label>
            <button className={styles.primary} disabled={busy}>
              Save name
            </button>
          </form>
          <nav>
            <a className={styles.link} href="/account/orders">
              My orders
            </a>
            <a className={styles.link} href="/account/security">
              Change password
            </a>
            <a className={styles.link} href="/wishlist">
              Wishlist
            </a>
            <a className={styles.link} href="/cart">
              Shopping bag
            </a>
            <a className={styles.link} href="/review-bag">
              Review device items
            </a>
          </nav>
          <button
            className={styles.secondary}
            onClick={async () => {
              try {
                await logout()
                window.location.assign('/')
              } catch {
                setMessage('Could not sign out. Please try again.')
              }
            }}
          >
            Sign out
          </button>
        </>
      )}
    </section>
  )
}

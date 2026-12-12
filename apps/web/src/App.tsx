import { useEffect, useState } from 'react'
import styles from './App.module.css'

type Status = 'checking' | 'connected' | 'unavailable'
export function App() {
  const [status, setStatus] = useState<Status>('checking')
  useEffect(() => {
    const controller = new AbortController()
    let active = true
    const timeout = window.setTimeout(() => {
      if (active) {
        active = false
        controller.abort()
        setStatus('unavailable')
      }
    }, 5000)
    fetch('/api/health', { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('API unavailable')
        const data: unknown = await response.json()
        if (
          typeof data !== 'object' ||
          data === null ||
          !('status' in data) ||
          data.status !== 'ok'
        )
          throw new Error('Invalid response')
        if (active) setStatus('connected')
      })
      .catch(() => {
        if (active) setStatus('unavailable')
      })
      .finally(() => window.clearTimeout(timeout))
    return () => {
      active = false
      window.clearTimeout(timeout)
      controller.abort()
    }
  }, [])
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <a href="/" className={styles.brand}>
          FORMLANE<span>.</span>
        </a>
        <span className={styles.label}>A fashion experience in the making</span>
      </header>
      <main className={styles.main}>
        <p className={styles.eyebrow}>Thoughtfully built · Est. 2026</p>
        <h1>
          Good style starts
          <br />
          <em>with intention.</em>
        </h1>
        <p className={styles.description}>
          Formlane is taking shape. We’re building a considered space for
          discovering pieces you’ll want to wear again and again.
        </p>
        <div className={styles.rule} />
        <p className={styles.status} role="status">
          <span className={styles.dot} data-status={status} />
          {status === 'checking'
            ? 'Checking connection'
            : status === 'connected'
              ? 'API connected'
              : 'API unavailable'}
        </p>
      </main>
      <footer className={styles.footer}>
        <span>© {new Date().getFullYear()} Formlane</span>
        <span>Made for what’s next.</span>
      </footer>
    </div>
  )
}

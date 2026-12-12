import { useEffect } from 'react'
import { updateMetadata } from '../metadata'
import styles from '../App.module.css'

export function NotFound() {
  useEffect(() => {
    updateMetadata('Not found — Formlane', 'This page could not be found.')
  }, [])
  return (
    <section className={`${styles.section} ${styles.notFound}`}>
      <h1>Page not found.</h1>
      <p>We couldn’t find what you’re looking for.</p>
      <a className={styles.button} href="/shop">
        Explore the collection
      </a>
    </section>
  )
}

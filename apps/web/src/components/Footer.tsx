import styles from '../App.module.css'

export function Footer() {
  return (
    <footer className={styles.footer}>
      <a className={styles.logo} href="/">
        FORMLANE
      </a>
      <p>Everyday forms, made for living.</p>
      <nav aria-label="Footer navigation">
        <a href="/shop">Shop all</a>
        <a href="/collections/women">Women</a>
        <a href="/collections/men">Men</a>
        <a href="/collections/accessories">Accessories</a>
      </nav>
      <small>© {new Date().getFullYear()} Formlane</small>
    </footer>
  )
}

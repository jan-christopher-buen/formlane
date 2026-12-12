import type { ReactNode } from 'react'
import type { State } from '../hooks/useResource'
import styles from '../App.module.css'

export function Result<T>({
  state,
  children,
}: {
  state: State<T>
  children: (data: T) => ReactNode
}) {
  if (state.status === 'loading')
    return (
      <p className={styles.message} role="status">
        Loading the collection…
      </p>
    )
  if (state.status === 'error')
    return (
      <div className={styles.message} role="alert">
        <p>We couldn’t load the collection. Please try again.</p>
        <button className={styles.filterButton} onClick={state.retry}>
          Try again
        </button>
      </div>
    )
  return children(state.data)
}

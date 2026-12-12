import { useEffect, useState } from 'react'
import { get } from '../api'

export type State<T> =
  | { status: 'loading' }
  | { status: 'error'; message: string; retry: () => void }
  | { status: 'ready'; data: T }
export function useResource<T>(url: string): State<T> {
  const [state, setState] = useState<State<T>>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setState({ status: 'loading' })
    get<T>(url, controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setState({ status: 'ready', data })
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setState({
            status: 'error',
            message: error instanceof Error ? error.message : 'request-failed',
            retry: () => setAttempt((n) => n + 1),
          })
      })
    return () => controller.abort()
  }, [url, attempt])
  return state
}

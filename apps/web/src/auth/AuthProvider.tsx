import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { z } from 'zod'
const customerSchema = z.object({
  id: z.string(),
  firstName: z.string(),
  email: z.string(),
})
export type Customer = z.infer<typeof customerSchema>
type Status = 'loading' | 'guest' | 'authenticated' | 'error'
type Auth = {
  status: Status
  customer: Customer | null
  request: (
    path: string,
    body: unknown,
    method?: string,
    expectedId?: string,
    preserveOnUnauthorized?: boolean,
  ) => Promise<unknown>
  authenticatedFetch: (
    url: string,
    options: RequestInit,
    expectedId: string,
    preserveOnUnauthorized?: boolean,
  ) => Promise<Response>
  refresh: () => Promise<Customer | null>
  logout: () => Promise<void>
}
const Context = createContext<Auth | null>(null)
export class RequestError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message)
  }
}
export function useAuth() {
  const value = useContext(Context)
  if (!value) throw new Error('AuthProvider missing')
  return value
}
const eventKey = 'formlane.auth.changed'
export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading')
  const [customer, setCustomer] = useState<Customer | null>(null)
  const customerRef = useRef<Customer | null>(null)
  const generation = useRef(0)
  const active = useRef<AbortController | null>(null)
  const refresh = useCallback(async () => {
    const n = ++generation.current
    active.current?.abort()
    const controller = new AbortController()
    active.current = controller
    setStatus('loading')
    customerRef.current = null
    setCustomer(null)
    try {
      const res = await fetch('/api/auth/session', {
        cache: 'no-store',
        signal: controller.signal,
      })
      if (!res.ok) throw new Error()
      const parsed = z
        .object({ customer: customerSchema.nullable() })
        .parse(await res.json())
      if (n === generation.current) {
        customerRef.current = parsed.customer
        setCustomer(parsed.customer)
        setStatus(parsed.customer ? 'authenticated' : 'guest')
      }
      return parsed.customer
    } catch (error) {
      if (n === generation.current && !controller.signal.aborted) {
        setCustomer(null)
        setStatus('error')
      }
      if (controller.signal.aborted) return null
      throw error
    }
  }, [])
  useEffect(() => {
    void refresh().catch(() => {})
    const page = (event: PageTransitionEvent) => {
      if (event.persisted) void refresh().catch(() => {})
    }
    const cross = (event: StorageEvent) => {
      if (event.key === eventKey) void refresh().catch(() => {})
    }
    window.addEventListener('pageshow', page)
    window.addEventListener('storage', cross)
    return () => {
      generation.current++
      active.current?.abort()
      window.removeEventListener('pageshow', page)
      window.removeEventListener('storage', cross)
    }
  }, [refresh])
  const authenticatedFetch = useCallback(
    async (
      url: string,
      options: RequestInit,
      expectedId: string,
      preserveOnUnauthorized = false,
    ) => {
      const response = await fetch(url, options)
      if (
        !preserveOnUnauthorized &&
        response.status === 401 &&
        customerRef.current?.id === expectedId
      ) {
        try {
          await refresh()
        } catch {
          /* Session status remains an explicit error. */
        }
      }
      return response
    },
    [refresh],
  )
  const request = useCallback(
    async (
      path: string,
      body: unknown,
      method = 'POST',
      expectedId?: string,
      preserveOnUnauthorized = false,
    ) => {
      const csrfRes = await fetch('/api/auth/csrf', { cache: 'no-store' })
      if (!csrfRes.ok)
        throw new Error('Could not verify the request. Please try again.')
      const { csrfToken } = z
        .object({ csrfToken: z.string() })
        .parse(await csrfRes.json())
      const accountId = expectedId || customerRef.current?.id
      const response = await fetch(`/api/auth${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrfToken,
          ...(expectedId || customerRef.current?.id
            ? { 'X-Formlane-Account': expectedId || customerRef.current!.id }
            : {}),
        },
        body: JSON.stringify(body),
        cache: 'no-store',
      })
      if (
        !preserveOnUnauthorized &&
        response.status === 401 &&
        accountId &&
        customerRef.current?.id === accountId
      ) {
        try {
          await refresh()
        } catch {
          /* Do not replay failed mutations. */
        }
      }
      const data: unknown = await response.json()
      if (!response.ok) {
        const result = z
          .object({ error: z.string(), code: z.string().optional() })
          .safeParse(data)
        throw new RequestError(
          result.success
            ? result.data.error
            : 'Request failed. Please try again.',
          response.status,
          result.success ? result.data.code : undefined,
        )
      }
      return data
    },
    [refresh],
  )
  const logout = useCallback(async () => {
    ++generation.current
    active.current?.abort()
    setCustomer(null)
    setStatus('loading')
    try {
      await request('/logout', {})
      customerRef.current = null
      setStatus('guest')
      try {
        localStorage.setItem(eventKey, crypto.randomUUID())
      } catch {
        /* Other tabs revalidate on navigation. */
      }
    } catch (error) {
      setStatus('error')
      throw error
    }
  }, [request])
  return (
    <Context.Provider
      value={{ status, customer, request, authenticatedFetch, refresh, logout }}
    >
      {children}
    </Context.Provider>
  )
}
export function notifyAuthChange() {
  try {
    localStorage.setItem(eventKey, crypto.randomUUID())
  } catch {
    /* Other tabs revalidate on navigation. */
  }
}

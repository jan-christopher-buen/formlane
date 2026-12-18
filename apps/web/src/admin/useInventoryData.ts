import { useEffect, useState } from 'react'
import { z } from 'zod'
import { useAuth } from '../auth/AuthProvider'
import { listSchema, metaSchema, option } from './inventoryContracts'

export function useInventoryData(query: string, retry: number) {
  const auth = useAuth(),
    account = auth.customer!.id
  const [data, setData] = useState<z.infer<typeof listSchema> | null>(null),
    [categories, setCategories] = useState<z.infer<typeof option>[]>([])
  const [error, setError] = useState(''),
    [loading, setLoading] = useState(true)
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    void auth
      .authenticatedFetch(
        `/api/auth/admin/inventory${query}`,
        { signal: controller.signal, cache: 'no-store' },
        account,
      )
      .then(async (r) => {
        if (!r.ok)
          throw new Error(
            r.status === 403
              ? 'Administrator access is required.'
              : 'Unable to load inventory.',
          )
        const next = listSchema.parse(await r.json())
        if (!controller.signal.aborted) {
          setData(next)
          setLoading(false)
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setError(e instanceof Error ? e.message : 'Unable to load inventory.')
          setLoading(false)
        }
      })
    return () => controller.abort()
  }, [query, retry, account, auth.authenticatedFetch])
  useEffect(() => {
    const controller = new AbortController()
    void auth
      .authenticatedFetch(
        '/api/auth/admin/product-metadata',
        { signal: controller.signal, cache: 'no-store' },
        account,
      )
      .then(async (r) => {
        if (!r.ok) throw Error()
        const m = metaSchema.parse(await r.json())
        if (!controller.signal.aborted) setCategories(m.data.categories)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [account, auth.authenticatedFetch])
  return { data, categories, error, loading }
}

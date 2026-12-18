import { render, screen, fireEvent } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { AuthProvider, useAuth } from './AuthProvider'
import { useState } from 'react'
function EditorProbe() {
  const auth = useAuth()
  const [failed, setFailed] = useState(false)
  if (!auth.customer) return <p>Checking session</p>
  return (
    <>
      <p>{auth.customer.firstName}</p>
      <button
        onClick={() =>
          void auth
            .request('/admin/products/id', {}, 'PATCH', auth.customer!.id, true)
            .catch(() => setFailed(true))
        }
      >
        Save
      </button>
      {failed && <p>Save failed</p>}
    </>
  )
}
afterEach(() => vi.unstubAllGlobals())
it('preserves the active editor on a mutation 401 when explicitly requested', async () => {
  const fetcher = vi.fn(async (url: string) =>
    url === '/api/auth/session'
      ? {
          ok: true,
          status: 200,
          json: async () => ({
            customer: {
              id: 'admin',
              firstName: 'Admin',
              email: 'admin@example.test',
            },
          }),
        }
      : url === '/api/auth/csrf'
        ? { ok: true, status: 200, json: async () => ({ csrfToken: 'test' }) }
        : {
            ok: false,
            status: 401,
            json: async () => ({ error: 'Please sign in.' }),
          },
  )
  vi.stubGlobal('fetch', fetcher)
  render(
    <AuthProvider>
      <EditorProbe />
    </AuthProvider>,
  )
  fireEvent.click(await screen.findByRole('button', { name: 'Save' }))
  await screen.findByText('Save failed')
  await vi.waitFor(() =>
    expect(fetcher).toHaveBeenCalledWith(
      '/api/auth/admin/products/id',
      expect.anything(),
    ),
  )
  expect(screen.getByText('Admin')).toBeInTheDocument()
  expect(
    fetcher.mock.calls.filter(([url]) => url === '/api/auth/session'),
  ).toHaveLength(1)
})

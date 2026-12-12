import { act, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { App } from './App'

describe('application shell', () => {
  it('renders the brand and checking state', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => {})),
    )
    render(<App />)
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'Good style starts',
    )
    expect(screen.getByRole('status')).toHaveTextContent('Checking connection')
  })
  it('shows a connected API', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue({ ok: true, json: async () => ({ status: 'ok' }) }),
    )
    render(<App />)
    expect(await screen.findByText('API connected')).toBeInTheDocument()
  })
  it('shows an unavailable API', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')))
    render(<App />)
    expect(await screen.findByText('API unavailable')).toBeInTheDocument()
  })
})

it.each([
  ['a non-success status', { ok: false }],
  [
    'an invalid response shape',
    { ok: true, json: async () => ({ status: 'wrong' }) },
  ],
  [
    'invalid JSON',
    {
      ok: true,
      json: async () => {
        throw new SyntaxError('bad JSON')
      },
    },
  ],
])('shows unavailable for %s', async (_label, response) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response))
  render(<App />)
  expect(await screen.findByText('API unavailable')).toBeInTheDocument()
})

it('times out a hanging request and ignores late responses', async () => {
  vi.useFakeTimers()
  let resolve!: (value: unknown) => void
  const fetchMock = vi.fn((_url: string, _options: { signal: AbortSignal }) => {
    void _url
    void _options
    return new Promise((done) => {
      resolve = done
    })
  })
  vi.stubGlobal('fetch', fetchMock)
  render(<App />)
  await act(async () => {
    await vi.advanceTimersByTimeAsync(5000)
  })
  expect(screen.getByRole('status')).toHaveTextContent('API unavailable')
  expect(fetchMock.mock.calls[0]?.[1].signal.aborted).toBe(true)
  await act(async () => {
    resolve({ ok: true, json: async () => ({ status: 'ok' }) })
    await Promise.resolve()
  })
  expect(screen.getByRole('status')).toHaveTextContent('API unavailable')
})

it('aborts and clears the timeout on unmount', () => {
  vi.useFakeTimers()
  const fetchMock = vi.fn((_url: string, _options: { signal: AbortSignal }) => {
    void _url
    void _options
    return new Promise(() => {})
  })
  vi.stubGlobal('fetch', fetchMock)
  const { unmount } = render(<App />)
  const signal = fetchMock.mock.calls[0]![1].signal
  unmount()
  expect(signal.aborted).toBe(true)
  expect(vi.getTimerCount()).toBe(0)
})

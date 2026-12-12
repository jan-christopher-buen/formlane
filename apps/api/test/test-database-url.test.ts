import { describe, expect, it } from 'vitest'
import { requireTestDatabaseUrl } from '../src/test-database-url.js'

describe('integration database safety', () => {
  const testUrl =
    'postgresql://test:secret@localhost:5432/formlane_test?schema=public'
  const devUrl =
    'postgresql://dev:secret@127.0.0.1:5432/formlane_dev?schema=public'
  it.each([
    [testUrl, devUrl],
    [
      'postgres://test@localhost:5433/formlane_test',
      'postgresql://dev@localhost/formlane',
    ],
    [
      'postgresql://formlane:formlane@localhost:5433/formlane_test?schema=public',
      'postgresql://formlane:formlane@localhost:5432/formlane?schema=public',
    ],
  ])(
    'accepts separate database names for native and container setups',
    (test, dev) => {
      expect(requireTestDatabaseUrl(test, dev)).toBe(test)
    },
  )
  it.each([
    [undefined, devUrl],
    [testUrl, undefined],
    ['not a url', devUrl],
    ['postgresql:///formlane_test', devUrl],
    [testUrl, 'postgresql:///formlane_dev'],
    ['https://localhost/formlane_test', devUrl],
    [testUrl, 'https://localhost/formlane_dev'],
    ['postgresql://localhost/formlane_dev', devUrl],
    [
      'postgresql://other@127.0.0.1/formlane_test',
      'postgres://dev@localhost:5432/formlane_test?schema=other',
    ],
    [testUrl + '&host=elsewhere', devUrl],
    [testUrl + '&dbname=other', devUrl],
    [testUrl + '&schema=other', devUrl],
    [testUrl, devUrl + '&options=-csearch_path%3Dother'],
    [testUrl + '#fragment', devUrl],
  ])('rejects unsafe or ambiguous configuration', (test, dev) => {
    expect(() => requireTestDatabaseUrl(test, dev)).toThrow()
    try {
      requireTestDatabaseUrl(test, dev)
    } catch (error) {
      expect(String(error)).not.toContain('secret')
    }
  })
})

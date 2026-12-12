import { describe, expect, it } from 'vitest'
import {
  requireTestDatabaseUrl,
  requireDevelopmentDatabaseUrl,
} from '../src/test-database-url.js'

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

describe('write-capable target safeguards', () => {
  const dev = 'postgresql://dev:secret@localhost/formlane_dev?schema=public'
  it.each([
    'postgresql://u:p@localhost/formlane_test',
    'postgresql://u:p@127.0.0.1:5433/formlane_test?schema=public',
    'postgresql://u:p@[::1]:5432/formlane_test',
  ])('accepts isolated local test target', (test) => {
    expect(requireTestDatabaseUrl(test, dev)).toBe(test)
  })
  it.each([
    'postgresql://u:p@remote.example/formlane_test',
    'postgresql://u:p@localhost/formlane_test?schema=other',
    'postgresql://u:p@localhost/formlane_test?schema=',
    'postgresql://u:p@localhost/formlane_test?host=remote',
  ])('rejects unsafe test target', (test) => {
    expect(() => requireTestDatabaseUrl(test, dev)).toThrow()
  })
  it('restricts development seeds to intended local databases and public schema', () => {
    expect(requireDevelopmentDatabaseUrl(dev, 'development')).toBe(dev)
    for (const url of [
      'postgresql://u:secret@localhost/formlane_test',
      'postgresql://u:secret@remote/formlane_dev',
      'postgresql://u:secret@localhost/formlane_dev?schema=other',
    ]) {
      expect(() => requireDevelopmentDatabaseUrl(url, 'development')).toThrow()
    }
    expect(() => requireDevelopmentDatabaseUrl(dev, 'production')).toThrow()
  })
})

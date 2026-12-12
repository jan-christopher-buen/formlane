import { describe, expect, it } from 'vitest'
import { requireTestDatabaseUrl } from '../src/test-database-url.js'

describe('integration database safety', () => {
  const testUrl = 'postgresql://test:secret@localhost:5432/formlane_test'
  it('accepts a separate test database', () => {
    expect(
      requireTestDatabaseUrl(
        testUrl,
        'postgresql://dev:secret@localhost:5432/formlane_dev',
      ),
    ).toBe(testUrl)
  })
  it.each([
    undefined,
    'postgresql://dev:secret@localhost:5432/formlane_dev',
    'postgresql://test:secret@localhost:5432/another_project',
    'https://localhost/formlane_test',
  ])('rejects an unsafe target before connecting: %s', (url) => {
    expect(() => requireTestDatabaseUrl(url, undefined)).toThrow()
  })
  it('rejects a test URL also configured as the development URL', () => {
    expect(() => requireTestDatabaseUrl(testUrl, testUrl)).toThrow()
  })
})

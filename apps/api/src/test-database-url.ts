/** Reject ambiguous targets before constructing the integration database client. */
function parseDatabaseUrl(value: string | undefined): URL {
  try {
    if (!value) throw new Error()
    const url = new URL(value)
    if (
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !url.hostname ||
      !/^\/[^/%]+$/.test(url.pathname) ||
      url.hash ||
      [...url.searchParams.keys()].some((key) => key !== 'schema') ||
      url.searchParams.getAll('schema').length > 1 ||
      (url.searchParams.has('schema') &&
        url.searchParams.get('schema') !== 'public')
    )
      throw new Error()
    return url
  } catch {
    throw new Error(
      'Integration tests require valid, unambiguous PostgreSQL URLs',
    )
  }
}

export function requireTestDatabaseUrl(
  url: string | undefined,
  developmentUrl: string | undefined,
): string {
  const test = parseDatabaseUrl(url)
  const development = parseDatabaseUrl(developmentUrl)
  if (
    !['localhost', '127.0.0.1', '[::1]'].includes(test.hostname) ||
    !/^\/formlane_test_disposable_[a-z0-9]{8,32}$/.test(test.pathname) ||
    development.pathname === test.pathname ||
    development.pathname === '/formlane_test'
  ) {
    throw new Error(
      'Integration tests require a separately named disposable database',
    )
  }
  return url!
}

export function requireDevelopmentDatabaseUrl(
  value: string | undefined,
  nodeEnv: string | undefined,
): string {
  const parsed = parseDatabaseUrl(value)
  if (
    nodeEnv === 'production' ||
    !['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname) ||
    !['/formlane_dev', '/formlane'].includes(parsed.pathname)
  ) {
    throw new Error('Seed requires a local development database')
  }
  return value!
}

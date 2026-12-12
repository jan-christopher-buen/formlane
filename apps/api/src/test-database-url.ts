/** Validate the integration-test target before constructing a database client. */
export function requireTestDatabaseUrl(
  url: string | undefined,
  developmentUrl: string | undefined,
): string {
  if (!url)
    throw new Error('TEST_DATABASE_URL is required for integration tests')
  const parsed = new URL(url)
  if (
    !['postgres:', 'postgresql:'].includes(parsed.protocol) ||
    parsed.pathname !== '/formlane_test' ||
    url === developmentUrl
  ) {
    throw new Error(
      'Integration tests require a separate database named formlane_test',
    )
  }
  return url
}

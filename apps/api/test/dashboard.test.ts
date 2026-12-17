import { expect, it } from 'vitest'
import { dashboardRange } from '../src/admin/dashboard.js'
it('uses seven Manila calendar days across UTC midnight', () => {
  const result = dashboardRange(
    undefined,
    undefined,
    new Date('2026-01-01T16:00:00Z'),
  )
  expect(result).toMatchObject({
    from: '2025-12-27',
    to: '2026-01-02',
    days: 7,
  })
  expect(result?.start.toISOString()).toBe('2025-12-26T16:00:00.000Z')
  expect(result?.end.toISOString()).toBe('2026-01-02T16:00:00.000Z')
})

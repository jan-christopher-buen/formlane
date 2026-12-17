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
it('resolves rolling 30-day presets at each Manila day and rejects contradictory ranges', () => {
  const before = new Date('2026-01-01T15:59:59Z')
  const after = new Date('2026-01-01T16:00:00Z')
  expect(dashboardRange(undefined, undefined, before, '30')).toMatchObject({
    from: '2025-12-03',
    to: '2026-01-01',
    days: 30,
  })
  expect(dashboardRange(undefined, undefined, after, '30')).toMatchObject({
    from: '2025-12-04',
    to: '2026-01-02',
    days: 30,
  })
  expect(dashboardRange('2025-12-04', '2026-01-02', after, '30')).toBeNull()
  expect(dashboardRange('2025-12-04', '2026-01-02', after)).toMatchObject({
    from: '2025-12-04',
    to: '2026-01-02',
  })
})

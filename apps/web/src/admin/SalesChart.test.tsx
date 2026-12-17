import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, it } from 'vitest'
import { SalesChart } from './SalesChart'
it('describes zero sales instead of inventing axis ticks', () => {
  render(<SalesChart daily={[{ date: '2026-01-01', sales: '0' }]} />)
  expect(screen.getByText('No sales in this period.')).toBeInTheDocument()
  expect(
    screen.queryByRole('group', { name: 'Daily sandbox sales chart' }),
  ).not.toBeInTheDocument()
  expect(screen.getByText('₱0')).toBeInTheDocument()
})
it('renders one point and exact accessible detail for a single day', () => {
  render(
    <SalesChart
      daily={[{ date: '2026-01-01', sales: '123456789012345678901' }]}
    />,
  )
  const point = screen.getByRole('img', { name: /2026-01-01/ })
  fireEvent.focus(point)
  expect(
    screen.getAllByText(/2026-01-01: ₱1,234,567,890,123,456,789.01/)[1],
  ).toBeInTheDocument()
  expect(
    within(
      screen.getByRole('group', { name: 'Daily sandbox sales chart' }),
    ).getAllByRole('img'),
  ).toHaveLength(1)
})
it('produces distinct ticks even for very small sales', () => {
  const { container } = render(
    <SalesChart
      daily={[
        { date: '2026-01-01', sales: '1' },
        { date: '2026-01-02', sales: '0' },
      ]}
    />,
  )
  const axis = container.querySelector('[aria-hidden="true"]')!
  const ticks = [...axis.querySelectorAll('span')].map(
    (node) => node.textContent,
  )
  expect(new Set(ticks).size).toBe(5)
  expect(ticks).toContain('₱0.01')
})
it('includes intermediate labels and a complete table for a long range', () => {
  const daily = Array.from({ length: 40 }, (_, i) => ({
    date: new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10),
    sales: String(i),
  }))
  render(<SalesChart daily={daily} />)
  expect(screen.getByText('01-21')).toBeInTheDocument()
  expect(screen.getAllByRole('row')).toHaveLength(41)
  const slider = screen.getByRole('slider', { name: 'Daily sales date' })
  fireEvent.focus(slider)
  fireEvent.keyDown(slider, { key: 'ArrowRight' })
  expect(slider).toHaveAttribute('aria-valuetext', '2026-01-02: ₱0.01')
  fireEvent.keyDown(slider, { key: 'End' })
  expect(slider).toHaveAttribute('aria-valuetext', '2026-02-09: ₱0.39')
})

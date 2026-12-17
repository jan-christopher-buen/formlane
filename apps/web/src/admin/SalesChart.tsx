import { useState } from 'react'
import type { Dashboard } from './contracts'
import styles from './Admin.module.css'

export function money(value: string | number | bigint) {
  const cents = BigInt(value)
  return `₱${(cents / 100n).toLocaleString('en-PH')}${cents % 100n ? `.${(cents % 100n).toString().padStart(2, '0')}` : ''}`
}
function axisStep(max: bigint) {
  const raw = (max + 3n) / 4n
  const unit = 10n ** BigInt((raw || 1n).toString().length - 1)
  for (const factor of [1n, 2n, 5n, 10n])
    if (factor * unit >= raw) return factor * unit
  return unit * 10n
}
export function SalesChart({ daily }: { daily: Dashboard['daily'] }) {
  const [selected, setSelected] = useState<number | null>(null)
  const maximum = daily.reduce(
    (max, entry) => (BigInt(entry.sales) > max ? BigInt(entry.sales) : max),
    0n,
  )
  const step = axisStep(maximum),
    top = step * 4n
  const x = (index: number) =>
    daily.length === 1 ? 500 : 30 + (index * 940) / (daily.length - 1)
  const y = (sales: string) =>
    175 - (Number((BigInt(sales) * 1000000n) / top) / 1000000) * 150
  const coordinates = daily
    .map((entry, i) => `${x(i)},${y(entry.sales)}`)
    .join(' ')
  const labelCount = Math.min(7, daily.length)
  const labelIndices = Array.from({ length: labelCount }, (_, index) =>
    labelCount === 1
      ? 0
      : Math.round((index * (daily.length - 1)) / (labelCount - 1)),
  )
  return (
    <div className={styles.chart}>
      {maximum === 0n ? (
        <p className={styles.chartEmpty}>No sales in this period.</p>
      ) : (
        <>
          <div className={styles.chartPlot}>
            <div className={styles.axis} aria-hidden="true">
              {[4n, 3n, 2n, 1n, 0n].map((n) => (
                <span key={String(n)}>{money(step * n)}</span>
              ))}
            </div>
            <svg
              viewBox="0 0 1000 200"
              preserveAspectRatio="none"
              role="group"
              aria-label="Daily sandbox sales chart"
            >
              {[25, 62.5, 100, 137.5, 175].map((line) => (
                <line
                  key={line}
                  x1="30"
                  y1={line}
                  x2="970"
                  y2={line}
                  stroke="#ccc"
                  vectorEffect="non-scaling-stroke"
                  aria-hidden="true"
                />
              ))}
              {daily.length > 1 && (
                <>
                  <polygon
                    points={`30,175 ${coordinates} 970,175`}
                    fill="#ececec"
                    aria-hidden="true"
                  />
                  <polyline
                    points={coordinates}
                    fill="none"
                    stroke="#111"
                    strokeWidth="3"
                    vectorEffect="non-scaling-stroke"
                    aria-hidden="true"
                  />
                </>
              )}
              {daily.length <= 31 &&
                daily.map((entry, i) => (
                  <circle
                    key={entry.date}
                    className={styles.point}
                    cx={x(i)}
                    cy={y(entry.sales)}
                    r="7"
                    tabIndex={0}
                    role="img"
                    aria-label={`${entry.date}: ${money(entry.sales)}`}
                    onFocus={() => setSelected(i)}
                    onBlur={() => setSelected(null)}
                    onMouseEnter={() => setSelected(i)}
                    onMouseLeave={() => setSelected(null)}
                  >
                    <title>
                      {entry.date}: {money(entry.sales)}
                    </title>
                  </circle>
                ))}
              {daily.length > 31 && (
                <rect
                  x="30"
                  y="20"
                  width="940"
                  height="160"
                  fill="transparent"
                  tabIndex={0}
                  role="slider"
                  aria-label="Daily sales date"
                  aria-valuemin={1}
                  aria-valuemax={daily.length}
                  aria-valuenow={(selected ?? 0) + 1}
                  aria-valuetext={`${daily[selected ?? 0]!.date}: ${money(daily[selected ?? 0]!.sales)}`}
                  onFocus={() => setSelected((current) => current ?? 0)}
                  onBlur={() => setSelected(null)}
                  onMouseMove={(event) => {
                    const bounds = event.currentTarget.getBoundingClientRect()
                    const fraction = Math.max(
                      0,
                      Math.min(1, (event.clientX - bounds.left) / bounds.width),
                    )
                    setSelected(Math.round(fraction * (daily.length - 1)))
                  }}
                  onMouseLeave={() => setSelected(null)}
                  onKeyDown={(event) => {
                    const current = selected ?? 0
                    const next =
                      event.key === 'Home'
                        ? 0
                        : event.key === 'End'
                          ? daily.length - 1
                          : event.key === 'ArrowRight' ||
                              event.key === 'ArrowUp'
                            ? Math.min(daily.length - 1, current + 1)
                            : event.key === 'ArrowLeft' ||
                                event.key === 'ArrowDown'
                              ? Math.max(0, current - 1)
                              : null
                    if (next !== null) {
                      event.preventDefault()
                      setSelected(next)
                    }
                  }}
                />
              )}
            </svg>
          </div>
          <div className={styles.chartLabels} aria-hidden="true">
            {labelIndices.map((i, position) => (
              <span
                key={i}
                className={
                  position > 0 && position < labelIndices.length - 1
                    ? styles.intermediate
                    : undefined
                }
              >
                {daily[i]!.date.slice(5)}
              </span>
            ))}
          </div>
          <p className={styles.pointDetail} aria-live="polite">
            {selected === null
              ? daily.length > 31
                ? 'Use the chart arrow keys or open the table for daily amounts.'
                : 'Focus a point or open the table for daily amounts.'
              : `${daily[selected]!.date}: ${money(daily[selected]!.sales)}`}
          </p>
        </>
      )}
      <details>
        <summary>View daily sales data</summary>
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Sales</th>
            </tr>
          </thead>
          <tbody>
            {daily.map((entry) => (
              <tr key={entry.date}>
                <td>{entry.date}</td>
                <td>{money(entry.sales)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  )
}

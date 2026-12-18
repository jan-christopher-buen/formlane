import type { Detail } from './inventoryContracts'
import styles from './Inventory.module.css'

export function MovementHistory({
  detail,
  page,
  setPage,
}: {
  detail: Detail
  page: number
  setPage: React.Dispatch<React.SetStateAction<number>>
}) {
  return (
    <>
      <h3>Movement history</h3>
      {detail.movements.length === 0 ? (
        <p>No movements yet.</p>
      ) : (
        <ol className={styles.history}>
          {detail.movements.map((m) => (
            <li key={m.id}>
              <strong>
                {m.reason === 'OPENING_BALANCE'
                  ? 'Opening balance'
                  : m.reason === 'CHECKOUT'
                    ? 'Checkout deduction'
                    : m.reason}
              </strong>
              <div>
                {m.quantityBefore} → {m.adjustment > 0 ? '+' : ''}
                {m.adjustment} → {m.quantityAfter}
              </div>
              <small>
                {m.actorKind}
                {m.actorId ? ` · ${m.actorId}` : ''}
                {m.reference ? ` · ${m.reference}` : ''} ·{' '}
                {new Date(m.createdAt).toLocaleString('en-PH', {
                  timeZone: 'Asia/Manila',
                })}
                {m.resultingVersion === null
                  ? ' · version unknown'
                  : ` · version ${m.resultingVersion}`}
              </small>
            </li>
          ))}
        </ol>
      )}
      <div className={styles.pages}>
        <button disabled={page <= 1} onClick={() => setPage((n) => n - 1)}>
          Previous
        </button>
        <span>
          Page {page} of {Math.max(detail.pagination.totalPages, 1)}
        </span>
        <button
          disabled={page >= detail.pagination.totalPages}
          onClick={() => setPage((n) => n + 1)}
        >
          Next
        </button>
      </div>
    </>
  )
}

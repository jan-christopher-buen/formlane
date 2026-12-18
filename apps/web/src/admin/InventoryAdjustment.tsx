import { useEffect, useRef, useState, type FormEvent } from 'react'
import { z } from 'zod'
import { RequestError, useAuth } from '../auth/AuthProvider'
import {
  detailSchema,
  type Item,
  type Detail,
  type Intent,
} from './inventoryContracts'
import { Thumbnail } from './InventoryThumbnail'
import { readRecovery } from './inventoryRecovery'
import { validateAdjustment } from './inventoryValidation'
import { MovementHistory } from './MovementHistory'
import styles from './Inventory.module.css'

export function Adjustment({
  item,
  onClose,
  onSuccess,
}: {
  item: Item
  onClose: () => void
  onSuccess: () => void
}) {
  const auth = useAuth(),
    account = auth.customer!.id,
    key = `formlane-inventory-intent:${account}:${item.variant.id}`
  const [detail, setDetail] = useState<Detail | null>(null),
    [page, setPage] = useState(1),
    [reload, setReload] = useState(0)
  const [direction, setDirection] = useState('add'),
    [quantity, setQuantity] = useState(''),
    [reason, setReason] = useState(''),
    [notes, setNotes] = useState('')
  const [recovery] = useState(() => readRecovery(key))
  const [intent, setIntent] = useState<Intent | null>(recovery.intent)
  const [baseline, setBaseline] = useState<{
    quantity: number
    version: number
  } | null>(null)
  const [error, setError] = useState(''),
    [success, setSuccess] = useState(''),
    [busy, setBusy] = useState(false),
    [review, setReview] = useState(false)
  const first = useRef<HTMLInputElement>(null),
    reasonField = useRef<HTMLInputElement>(null),
    inFlight = useRef(false),
    panel = useRef<HTMLElement>(null),
    requestGeneration = useRef(0),
    latest = useRef<Item | null>(null)
  const baselineRef = useRef(baseline)
  baselineRef.current = baseline
  const dirty = !!(quantity || reason || notes || intent || direction !== 'add')
  useEffect(() => {
    if (detail) first.current?.focus()
  }, [detail?.data.variant.id])
  useEffect(() => {
    if (intent && !quantity && !reason && !notes) {
      setDirection(intent.adjustment < 0 ? 'remove' : 'add')
      setQuantity(String(Math.abs(intent.adjustment)))
      setReason(intent.reason)
      setNotes(intent.notes)
    }
  }, [intent, quantity, reason, notes])
  useEffect(() => {
    const unload = (event: BeforeUnloadEvent) => {
      if (dirty) {
        event.preventDefault()
        event.returnValue = ''
      }
    }
    addEventListener('beforeunload', unload)
    return () => removeEventListener('beforeunload', unload)
  }, [dirty])
  const close = () => {
    if (busy) return
    if (intent) {
      if (
        !confirm(
          'Leave this adjustment? The unresolved request will be retained for retry.',
        )
      )
        return
    } else if (dirty && !confirm('Discard the current adjustment draft?'))
      return
    onClose()
  }
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        close()
      }
    }
    document.addEventListener('keydown', handler)
    return () => document.removeEventListener('keydown', handler)
  })
  useEffect(() => {
    const c = new AbortController()
    const generation = ++requestGeneration.current
    setError('')
    void auth
      .authenticatedFetch(
        `/api/auth/admin/inventory/${encodeURIComponent(item.variant.id)}?page=${page}`,
        { signal: c.signal, cache: 'no-store' },
        account,
      )
      .then(async (r) => {
        if (!r.ok)
          throw Error(
            r.status === 403
              ? 'Administrator access is required.'
              : 'Unable to load stock and history.',
          )
        const next = detailSchema.parse(await r.json())
        if (!c.signal.aborted && generation === requestGeneration.current) {
          const current =
            latest.current && latest.current.version > next.data.version
              ? latest.current
              : next.data
          latest.current = current
          if (
            baselineRef.current &&
            baselineRef.current.version !== current.version
          )
            setReview(true)
          setDetail({ ...next, data: current })
        }
      })
      .catch((e) => {
        if (!c.signal.aborted && generation === requestGeneration.current) {
          setSuccess('')
          setError(e instanceof Error ? e.message : 'Unable to load stock.')
        }
      })
    return () => c.abort()
  }, [account, auth.authenticatedFetch, item.variant.id, page, reload])
  const beginDraft = () => {
    setSuccess('')
    if (!baselineRef.current && detail) {
      const value = {
        quantity: detail.data.quantity,
        version: detail.data.version,
      }
      baselineRef.current = value
      setBaseline(value)
    }
  }
  const { adjustment, after, quantityError, valid } = validateAdjustment(
    quantity,
    direction,
    baseline,
    reason,
    notes,
  )
  const send = async (payload: Intent) => {
    if (inFlight.current) return
    inFlight.current = true
    requestGeneration.current++
    setBusy(true)
    setSuccess('')
    setError('')
    try {
      const result = await auth.request(
        `/admin/inventory/${encodeURIComponent(item.variant.id)}/adjustments`,
        payload,
        'POST',
        account,
        true,
      )
      const confirmed = z
        .object({
          data: z.object({
            inventory: z.object({
              quantity: z.number().int().nonnegative(),
              version: z.number().int().positive(),
            }),
            replayed: z.boolean(),
          }),
        })
        .parse(result)
      if (
        latest.current &&
        confirmed.data.inventory.version >= latest.current.version
      ) {
        latest.current = { ...latest.current, ...confirmed.data.inventory }
      }
      sessionStorage.removeItem(key)
      setIntent(null)
      baselineRef.current = null
      setBaseline(null)
      setDirection('add')
      setQuantity('')
      setReason('')
      setNotes('')
      setSuccess('Stock adjustment saved.')
      setReload((n) => n + 1)
      onSuccess()
    } catch (e) {
      if (e instanceof RequestError && e.status === 409) {
        if (e.message !== 'Inventory changed. Refresh and retry.') {
          setIntent(payload)
          setError(
            'This request key conflicts with another adjustment. Keep the request and seek assistance before retrying.',
          )
          return
        }
        try {
          sessionStorage.removeItem(key)
        } catch {
          setIntent(payload)
          setError(
            'Unable to clear the saved request. Restore browser storage and retry the original request.',
          )
          return
        }
        setIntent(null)
        setReview(true)
        setDetail(null)
        setError(
          'Stock changed or this request conflicts. Review the latest stock before submitting again.',
        )
        setReload((n) => n + 1)
      } else if (
        e instanceof RequestError &&
        (e.status === 401 || e.status === 403)
      ) {
        setIntent(payload)
        setError(
          'Your session or administrator access needs attention. The original request is retained for a safe retry.',
        )
      } else if (
        e instanceof RequestError &&
        e.status >= 400 &&
        e.status < 500 &&
        e.status !== 408 &&
        e.status !== 429
      ) {
        try {
          sessionStorage.removeItem(key)
        } catch {
          setIntent(payload)
          setError(
            'Unable to clear the saved request. Restore browser storage and retry the original request.',
          )
          return
        }
        setIntent(null)
        setError(e.message)
      } else {
        setIntent(payload)
        setError(
          'The result is uncertain. Retry the same adjustment to safely check its outcome.',
        )
      }
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    setSuccess('')
    if (busy || !detail || review || recovery.blocked) return
    if (intent) {
      void send(intent)
      return
    }
    if (!valid || !baseline) {
      setError(
        'Enter a positive whole quantity, a reason, and a valid resulting stock.',
      )
      if (!quantity || quantityError) first.current?.focus()
      else reasonField.current?.focus()
      return
    }
    if (
      !confirm(
        `Confirm adjustment from ${baseline.quantity} to ${after} units?`,
      )
    )
      return
    const payload = {
      version: baseline.version,
      adjustment,
      reason: reason.trim(),
      notes: notes.trim(),
      idempotencyKey: crypto.randomUUID(),
    }
    try {
      sessionStorage.setItem(key, JSON.stringify(payload))
    } catch {
      setError(
        'Unable to safely save this request for recovery. Check browser storage and try again.',
      )
      return
    }
    setIntent(payload)
    void send(payload)
  }
  const current = detail?.data ?? item
  return (
    <aside ref={panel} className={styles.panel} aria-label="Adjust stock">
      <div className={styles.panelTitle}>
        <h2>Adjust stock</h2>
        <button aria-label="Close adjustment" onClick={close}>
          ×
        </button>
      </div>
      <div className={styles.product}>
        <Thumbnail item={current} />
        <div>
          <strong>{current.variant.product.name}</strong>
          <p>
            {current.variant.color.name} / {current.variant.size.name}
          </p>
          <p>SKU {current.variant.sku}</p>
        </div>
      </div>
      {!detail && !error && <p role="status">Loading stock…</p>}
      {error && (
        <div role="alert" id="inventory-adjustment-error">
          {error}{' '}
          {!detail && (
            <button onClick={() => setReload((n) => n + 1)}>Retry</button>
          )}
        </div>
      )}
      {success && <p role="status">{success}</p>}
      {recovery.blocked && (
        <p role="alert">
          A saved request could not be safely recovered. Adjustments are
          unavailable until browser storage can be reviewed.
        </p>
      )}
      {detail && (
        <>
          <p className={styles.current}>
            Current stock <strong>{detail.data.quantity} units</strong>
          </p>
          {review && (
            <p>
              Current stock is {detail.data.quantity}.{' '}
              <button
                onClick={() => {
                  baselineRef.current = {
                    quantity: detail.data.quantity,
                    version: detail.data.version,
                  }
                  setBaseline(baselineRef.current)
                  setReview(false)
                }}
              >
                I reviewed the updated stock
              </button>
            </p>
          )}
          <form onSubmit={submit}>
            <fieldset disabled={busy || !!intent}>
              <label>
                Adjustment type
                <select
                  value={direction}
                  onChange={(e) => {
                    beginDraft()
                    setDirection(e.target.value)
                  }}
                >
                  <option value="add">Add stock</option>
                  <option value="remove">Remove stock</option>
                </select>
              </label>
              <label>
                Quantity
                <input
                  ref={first}
                  type="number"
                  min="1"
                  step="1"
                  aria-describedby={
                    quantityError
                      ? 'inventory-quantity-error'
                      : error
                        ? 'inventory-adjustment-error'
                        : undefined
                  }
                  aria-invalid={!!quantityError}
                  value={quantity}
                  onChange={(e) => {
                    beginDraft()
                    setQuantity(e.target.value)
                  }}
                  required
                />
              </label>
              {quantityError && (
                <p id="inventory-quantity-error" role="alert">
                  {quantityError}
                </p>
              )}
              <p className={styles.current}>
                New stock{' '}
                <strong>
                  {Number.isFinite(after) && quantity && !quantityError
                    ? `${after} units`
                    : '—'}
                </strong>
              </p>
              <label>
                Reason
                <input
                  ref={reasonField}
                  value={reason}
                  maxLength={100}
                  aria-describedby={
                    error ? 'inventory-adjustment-error' : undefined
                  }
                  onChange={(e) => {
                    beginDraft()
                    setReason(e.target.value)
                  }}
                  required
                />
              </label>
              <label>
                Notes (optional)
                <textarea
                  value={notes}
                  maxLength={500}
                  onChange={(e) => {
                    beginDraft()
                    setNotes(e.target.value)
                  }}
                />
              </label>
            </fieldset>
            {intent && (
              <p>
                Pending adjustment: {intent.adjustment > 0 ? '+' : ''}
                {intent.adjustment} units, {intent.reason}. Retry sends the
                original request.
              </p>
            )}
            <button
              className={styles.primary}
              disabled={busy || review || recovery.blocked}
            >
              {busy
                ? 'Saving…'
                : intent
                  ? 'Retry adjustment'
                  : 'Save adjustment'}
            </button>
            <button type="button" onClick={close} disabled={busy}>
              Cancel
            </button>
          </form>
          <MovementHistory detail={detail} page={page} setPage={setPage} />
        </>
      )}
    </aside>
  )
}

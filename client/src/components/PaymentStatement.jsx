import { useCallback, useEffect, useState } from 'react'
import Button from './Button.jsx'
import Card from './Card.jsx'
import { fetchEntryStatement, submitEntryPayment } from '../services/task2.js'
import { formatKarachiDate } from '../utils/karachiTime.js'

const currency = new Intl.NumberFormat('en-PK', {
  maximumFractionDigits: 0,
})

function PaymentStatement({ entryId }) {
  const [statement, setStatement] = useState(null)
  const [reference, setReference] = useState('')
  const [idempotencyKey, setIdempotencyKey] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const loadStatement = useCallback(async () => {
    try {
      setStatement(await fetchEntryStatement(entryId))
      setError('')
    } catch (requestError) {
      setError(
        requestError.response?.data?.error?.message ||
          'Unable to load this entry statement.',
      )
    } finally {
      setLoading(false)
    }
  }, [entryId])

  useEffect(() => {
    let active = true
    fetchEntryStatement(entryId)
      .then((result) => {
        if (active) setStatement(result)
      })
      .catch((requestError) => {
        if (active) {
          setError(
            requestError.response?.data?.error?.message ||
              'Unable to load this entry statement.',
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [entryId])

  async function handleSubmit(event) {
    event.preventDefault()
    const key = idempotencyKey || crypto.randomUUID()
    setIdempotencyKey(key)
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await submitEntryPayment(entryId, { reference, idempotencyKey: key })
      setReference('')
      setIdempotencyKey('')
      setNotice('Payment reference submitted for administrator verification.')
      await loadStatement()
    } catch (requestError) {
      setError(
        requestError.response?.data?.error?.message ||
          'Unable to submit this payment reference.',
      )
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return <p className="mt-4 text-sm text-slate-500">Loading invoice statement…</p>
  }

  if (!statement) {
    return error
      ? <p className="mt-4 text-sm text-rose-700" role="alert">{error}</p>
      : null
  }

  const { invoice } = statement
  const currentRefundEntitlement = statement.refund?.entitlements.find(
    (entitlement) => entitlement.state === 'current',
  )

  return (
    <Card className="mt-5 bg-slate-50 p-4 shadow-none">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-bold text-navy-950">Entry statement</h3>
          <p className="mt-1 text-xs text-slate-500">
            Confirmed {formatKarachiDate(invoice.confirmedAt)}
          </p>
        </div>
        <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold capitalize text-slate-700">
          {invoice.status}
        </span>
      </div>

      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
        <div>
          <dt className="text-slate-500">Original event fee</dt>
          <dd className="font-semibold text-navy-950">PKR {currency.format(invoice.baseFeePkr)}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Discount ({invoice.discountPercent}%)</dt>
          <dd className="font-semibold text-navy-950">PKR {currency.format(invoice.discountPkr)}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Final amount due</dt>
          <dd className="font-semibold text-navy-950">PKR {currency.format(invoice.amountDuePkr)}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Verified payments</dt>
          <dd className="font-semibold text-navy-950">PKR {currency.format(invoice.verifiedAmountPkr)}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Outstanding balance</dt>
          <dd className="font-semibold text-navy-950">PKR {currency.format(invoice.balancePkr)}</dd>
        </div>
      </dl>

      {statement.payments.length > 0 && (
        <div className="mt-5">
          <h4 className="text-sm font-semibold text-navy-950">Payment submissions</h4>
          <ul className="mt-2 space-y-2">
            {statement.payments.map((payment) => (
              <li
                className="flex flex-wrap justify-between gap-x-4 gap-y-1 rounded-lg bg-white px-3 py-2 text-sm"
                key={payment.id}
              >
                <span className="min-w-0 break-all text-slate-700">
                  {payment.reference} · PKR {currency.format(payment.amountPkr)}
                </span>
                <span className="text-slate-500">
                  <span className="capitalize">{payment.status}</span>
                  {' · '}
                  {formatKarachiDate(payment.submittedAt)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {statement.refund && (
        <div className="mt-5 border-t border-slate-200 pt-4">
          <h4 className="text-sm font-semibold text-navy-950">Refund history</h4>
          <p className="mt-1 text-xs text-slate-500">
            {currentRefundEntitlement?.source === 'event_cancellation'
              ? 'Event cancellation · 100% of verified payments'
              : currentRefundEntitlement?.source === 'organizer_withdrawal'
                ? 'Organizer withdrawal · 100% of verified payments'
                : 'Voluntary withdrawal · 70% of verified payments'}
          </p>
          <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-slate-500">Current entitlement</dt>
              <dd className="font-semibold text-navy-950">
                PKR {currency.format(statement.refund.currentEntitlementPkr)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Already refunded</dt>
              <dd className="font-semibold text-navy-950">
                PKR {currency.format(statement.refund.refundedPkr)}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Remaining refund due</dt>
              <dd className="font-semibold text-navy-950">
                PKR {currency.format(statement.refund.remainingPkr)}
              </dd>
            </div>
          </dl>
          <ul className="mt-3 space-y-2">
            {statement.refund.entitlements.map((entitlement) => (
              <li
                className="flex flex-wrap justify-between gap-2 rounded-lg bg-white px-3 py-2 text-sm"
                key={entitlement.id}
              >
                <span className="text-slate-700">
                  Version {entitlement.version} · {entitlement.source.replace(/_/g, ' ')} · {entitlement.percent}%
                </span>
                <span className="text-slate-600">
                  PKR {currency.format(entitlement.entitlementPkr)} · {entitlement.state}
                </span>
              </li>
            ))}
          </ul>
          {statement.refund.installments.length > 0 && (
            <ul className="mt-3 space-y-2">
              {statement.refund.installments.map((installment) => (
                <li
                  className="flex flex-wrap justify-between gap-2 rounded-lg bg-white px-3 py-2 text-sm"
                  key={installment.id}
                >
                  <span className="break-all text-slate-700">
                    {installment.transactionId} · PKR {currency.format(installment.amountPkr)}
                  </span>
                  <span className="text-slate-500">
                    {formatKarachiDate(installment.festivalAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {invoice.status === 'voided' && (
        <p className="mt-4 rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-700">
          The outstanding invoice balance of PKR {currency.format(invoice.voidedBalancePkr)} was voided.
          {invoice.voidReason && <> {invoice.voidReason}</>}
        </p>
      )}

      {statement.canSubmit ? (
        <form className="mt-5 border-t border-slate-200 pt-4" onSubmit={handleSubmit}>
          <label className="block text-sm font-semibold text-navy-950" htmlFor={`payment-reference-${entryId}`}>
            Simulated payment reference
          </label>
          <p className="mt-1 text-xs text-slate-500">
            Submit one reference for the full outstanding balance of PKR {currency.format(invoice.balancePkr)}. Do not enter bank or card details.
          </p>
          <div className="mt-3 flex flex-col gap-3 sm:flex-row">
            <input
              autoComplete="off"
              className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-950 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
              disabled={busy}
              id={`payment-reference-${entryId}`}
              maxLength={120}
              onChange={(event) => {
                setReference(event.target.value)
                setIdempotencyKey('')
              }}
              required
              value={reference}
            />
            <Button disabled={busy || !reference.trim()} type="submit">
              {busy ? 'Submitting…' : 'Submit payment reference'}
            </Button>
          </div>
        </form>
      ) : statement.hasPendingPayment ? (
        <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          A payment is awaiting administrator verification. You can submit a replacement with a new reference if it is rejected.
        </p>
      ) : statement.entryStatus !== 'confirmed' && invoice.status === 'unpaid' ? (
        <p className="mt-4 text-sm text-slate-600">
          This entry is no longer confirmed and cannot receive new payment submissions. Its statement remains available to the roster.
        </p>
      ) : invoice.status === 'unpaid' && invoice.balancePkr > 0 ? (
        <p className="mt-4 text-sm text-slate-600">
          Only the workshop entrant or recorded team captain can submit payment. All roster members can view this statement.
        </p>
      ) : null}

      {notice && <p className="mt-3 text-sm text-emerald-700" role="status">{notice}</p>}
      {error && <p className="mt-3 text-sm text-rose-700" role="alert">{error}</p>}
    </Card>
  )
}

export default PaymentStatement

import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, CreditCard, RefreshCw, X } from 'lucide-react'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import PageHeader from '../components/PageHeader.jsx'
import { decideAdminPayment, fetchAdminPayments } from '../services/payments.js'
import { formatKarachiDate } from '../utils/karachiTime.js'

const currency = new Intl.NumberFormat('en-PK', {
  maximumFractionDigits: 0,
})

const statusStyles = {
  pending: 'bg-amber-100 text-amber-900',
  verified: 'bg-emerald-100 text-emerald-800',
  rejected: 'bg-rose-100 text-rose-800',
  voided: 'bg-slate-200 text-slate-700',
}

function getErrorMessage(error) {
  return (
    error.response?.data?.error?.message ||
    error.message ||
    'Unable to manage payment submissions.'
  )
}

function AdminPaymentsPage() {
  const [status, setStatus] = useState('pending')
  const [page, setPage] = useState(1)
  const [result, setResult] = useState(null)
  const [reasons, setReasons] = useState({})
  const [busyId, setBusyId] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const requestKeys = useRef(new Map())

  const loadPayments = useCallback(async () => {
    setLoading(true)
    try {
      setResult(await fetchAdminPayments({ status, page, limit: 30 }))
      setError('')
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setLoading(false)
    }
  }, [page, status])

  useEffect(() => {
    let active = true
    fetchAdminPayments({ status, page, limit: 30 })
      .then((response) => {
        if (active) {
          setResult(response)
          setError('')
        }
      })
      .catch((requestError) => {
        if (active) setError(getErrorMessage(requestError))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [page, status])

  async function handleDecision(payment, decision) {
    const reason = decision === 'rejected'
      ? reasons[payment.id]?.trim() || ''
      : ''
    const requestKey = `${payment.id}:${decision}:${reason}`
    let idempotencyKey = requestKeys.current.get(requestKey)
    if (!idempotencyKey) {
      idempotencyKey = crypto.randomUUID()
      requestKeys.current.set(requestKey, idempotencyKey)
    }

    setBusyId(payment.id)
    setError('')
    setNotice('')
    try {
      const response = await decideAdminPayment(
        payment.id,
        decision,
        reason,
        idempotencyKey,
      )
      requestKeys.current.delete(requestKey)
      setNotice(
        response.verification.decision === 'verified'
          ? 'Payment verified and invoice balance updated.'
          : 'Payment rejected. Its reference remains reserved.',
      )
      if (decision === 'rejected') {
        setReasons((current) => ({ ...current, [payment.id]: '' }))
      }
      await loadPayments()
    } catch (requestError) {
      const message = getErrorMessage(requestError)
      if (requestError.response?.status === 409) {
        await loadPayments()
      }
      setError(message)
    } finally {
      setBusyId('')
    }
  }

  const payments = result?.payments || []
  const pagination = result?.pagination

  return (
    <section>
      <PageHeader
        eyebrow="Administrator"
        title="Payment management"
        description="Review simulated payment references, verify full-balance submissions, and retain an immutable decision history."
        actions={
          <Button disabled={loading} onClick={loadPayments} variant="secondary">
            <RefreshCw size={16} aria-hidden="true" />
            Refresh
          </Button>
        }
      />

      <Card className="mb-5 flex flex-wrap items-center justify-between gap-4 p-4">
        <div>
          <p className="text-sm font-semibold text-navy-950">Payment records</p>
          <p className="mt-1 text-xs text-slate-500">
            Verification settles the invoice; rejection leaves the balance due.
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
          Show
          <select
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-950"
            onChange={(event) => {
              const nextStatus = event.target.value
              if (nextStatus !== status || page !== 1) setLoading(true)
              setPage(1)
              setStatus(nextStatus)
            }}
            value={status}
          >
            <option value="pending">Pending</option>
            <option value="verified">Verified</option>
            <option value="rejected">Rejected</option>
            <option value="voided">Voided</option>
            <option value="all">All submissions</option>
          </select>
        </label>
      </Card>

      {error && (
        <p
          className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          role="alert"
        >
          {error}
        </p>
      )}
      {notice && (
        <p
          className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
          role="status"
        >
          {notice}
        </p>
      )}

      {loading ? (
        <p className="py-12 text-center text-sm text-slate-500">Loading payment submissions…</p>
      ) : payments.length ? (
        <div className="space-y-4">
          {payments.map((payment) => (
            <Card className="p-5" key={payment.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                    <CreditCard size={19} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-bold uppercase tracking-wide text-teal-700">
                      {payment.entry.eventCode} · {payment.entry.eventFormat}
                    </p>
                    <h2 className="mt-1 break-all font-bold text-navy-950">
                      Reference: {payment.reference}
                    </h2>
                    <p className="mt-1 text-sm text-slate-600">
                      {payment.entry.teamName || 'Individual entrant'}
                      {' · '}
                      {payment.entry.roster.map(({ name }) => name).join(', ')}
                    </p>
                  </div>
                </div>
                <span
                  className={`rounded-full px-3 py-1 text-xs font-semibold capitalize ${statusStyles[payment.status] || statusStyles.voided}`}
                >
                  {payment.status}
                </span>
              </div>

              <div className="mt-5 grid gap-4 border-t border-slate-100 pt-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <p className="text-slate-500">Submitted amount</p>
                  <p className="mt-1 font-semibold text-navy-950">PKR {currency.format(payment.amountPkr)}</p>
                </div>
                <div>
                  <p className="text-slate-500">Invoice total</p>
                  <p className="mt-1 font-semibold text-navy-950">PKR {currency.format(payment.invoice.amountDuePkr)}</p>
                </div>
                <div>
                  <p className="text-slate-500">Verified so far</p>
                  <p className="mt-1 font-semibold text-navy-950">PKR {currency.format(payment.invoice.verifiedAmountPkr)}</p>
                </div>
                <div>
                  <p className="text-slate-500">Outstanding balance</p>
                  <p className="mt-1 font-semibold text-navy-950">PKR {currency.format(payment.invoice.balancePkr)}</p>
                </div>
                <div>
                  <p className="text-slate-500">Invoice status</p>
                  <p className="mt-1 font-semibold capitalize text-navy-950">{payment.invoice.status}</p>
                </div>
                <div>
                  <p className="text-slate-500">Entry status</p>
                  <p className="mt-1 font-semibold capitalize text-navy-950">{payment.entry.status}</p>
                </div>
                <div className="sm:col-span-2">
                  <p className="text-slate-500">Submitted at (festival clock)</p>
                  <p className="mt-1 font-semibold text-navy-950">{formatKarachiDate(payment.submittedAt)}</p>
                </div>
              </div>

              {payment.decision && (
                <div className="mt-4 rounded-lg bg-slate-50 p-4 text-sm">
                  <p className="font-semibold capitalize text-navy-950">
                    {payment.decision.outcome}
                    {' · '}
                    {payment.decision.decidedByName || payment.decision.decidedBy}
                  </p>
                  <p className="mt-1 text-slate-600">
                    Decided {formatKarachiDate(payment.decision.festivalAt)}
                    {payment.decision.reason ? ` · ${payment.decision.reason}` : ''}
                  </p>
                </div>
              )}

              {payment.status === 'pending' && (
                <div className="mt-5 flex flex-col gap-3 border-t border-slate-100 pt-4">
                  <label className="block text-sm font-semibold text-navy-950" htmlFor={`payment-reason-${payment.id}`}>
                    Rejection reason
                    <textarea
                      className="mt-2 min-h-20 w-full rounded-lg border border-slate-300 px-3 py-2 font-normal text-navy-950 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
                      id={`payment-reason-${payment.id}`}
                      maxLength={500}
                      onChange={(event) =>
                        setReasons((current) => ({
                          ...current,
                          [payment.id]: event.target.value,
                        }))
                      }
                      placeholder="Required only when rejecting"
                      value={reasons[payment.id] || ''}
                    />
                  </label>
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button
                      disabled={busyId === payment.id || !reasons[payment.id]?.trim()}
                      onClick={() => handleDecision(payment, 'rejected')}
                      variant="danger"
                    >
                      <X size={16} aria-hidden="true" />
                      {busyId === payment.id ? 'Saving…' : 'Reject'}
                    </Button>
                    <Button
                      disabled={busyId === payment.id}
                      onClick={() => handleDecision(payment, 'verified')}
                    >
                      <Check size={16} aria-hidden="true" />
                      {busyId === payment.id ? 'Saving…' : 'Verify payment'}
                    </Button>
                  </div>
                </div>
              )}
            </Card>
          ))}
        </div>
      ) : (
        <Card className="p-10 text-center">
          <CreditCard className="mx-auto text-teal-700" size={26} aria-hidden="true" />
          <h2 className="mt-3 font-bold text-navy-950">No matching payment submissions</h2>
          <p className="mt-1 text-sm text-slate-600">
            {status === 'pending'
              ? 'There are no payments waiting for review.'
              : 'No payment records match this filter.'}
          </p>
        </Card>
      )}

      {pagination?.pages > 1 && (
        <div className="mt-5 flex items-center justify-between">
          <p className="text-sm text-slate-600">
            Page {pagination.page} of {pagination.pages} · {pagination.total} records
          </p>
          <div className="flex gap-2">
            <Button
              disabled={page <= 1 || loading}
              onClick={() => {
                setPage((current) => current - 1)
                setLoading(true)
              }}
              variant="secondary"
            >
              Previous
            </Button>
            <Button
              disabled={page >= pagination.pages || loading}
              onClick={() => {
                setPage((current) => current + 1)
                setLoading(true)
              }}
              variant="secondary"
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </section>
  )
}

export default AdminPaymentsPage

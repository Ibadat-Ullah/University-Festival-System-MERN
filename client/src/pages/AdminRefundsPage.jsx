import { useCallback, useEffect, useRef, useState } from 'react'
import { Banknote, RefreshCw } from 'lucide-react'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import PageHeader from '../components/PageHeader.jsx'
import { fetchAdminRefunds, recordRefundInstallment } from '../services/refunds.js'
import { formatKarachiDate } from '../utils/karachiTime.js'

const currency = new Intl.NumberFormat('en-PK', { maximumFractionDigits: 0 })

function getErrorMessage(error) {
  return (
    error.response?.data?.error?.message ||
    error.message ||
    'Unable to manage refund installments.'
  )
}

function AdminRefundsPage() {
  const [state, setState] = useState('current')
  const [page, setPage] = useState(1)
  const [result, setResult] = useState(null)
  const [amounts, setAmounts] = useState({})
  const [transactionIds, setTransactionIds] = useState({})
  const [busyId, setBusyId] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const requestKeys = useRef(new Map())

  const loadRefunds = useCallback(async () => {
    setLoading(true)
    try {
      setResult(await fetchAdminRefunds({ state, page, limit: 50 }))
      setError('')
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setLoading(false)
    }
  }, [page, state])

  useEffect(() => {
    let active = true
    fetchAdminRefunds({ state, page, limit: 50 })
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
  }, [page, state])

  async function handleInstallment(refund) {
    const rawAmount = amounts[refund.entryId] || ''
    const amountPkr = Number(rawAmount)
    const transactionId = (transactionIds[refund.entryId] || '').trim()
    if (!Number.isSafeInteger(amountPkr) || amountPkr < 1 || amountPkr > refund.remainingPkr) {
      setError(`Enter a whole-rupee amount from PKR 1 to PKR ${refund.remainingPkr}.`)
      return
    }
    if (!transactionId) {
      setError('Refund transaction ID is required.')
      return
    }

    const requestKey = `${refund.entryId}:${transactionId.toLowerCase()}:${amountPkr}`
    let idempotencyKey = requestKeys.current.get(requestKey)
    if (!idempotencyKey) {
      idempotencyKey = crypto.randomUUID()
      requestKeys.current.set(requestKey, idempotencyKey)
    }

    setBusyId(refund.entryId)
    setError('')
    setNotice('')
    try {
      await recordRefundInstallment(refund.entryId, {
        transactionId,
        amountPkr,
        idempotencyKey,
      })
      requestKeys.current.delete(requestKey)
      setAmounts((current) => ({ ...current, [refund.entryId]: '' }))
      setTransactionIds((current) => ({ ...current, [refund.entryId]: '' }))
      setNotice(`Refund installment of PKR ${currency.format(amountPkr)} recorded.`)
      await loadRefunds()
    } catch (requestError) {
      setError(getErrorMessage(requestError))
      if (requestError.response?.status === 409) await loadRefunds()
    } finally {
      setBusyId('')
    }
  }

  const refunds = result?.refunds || []

  return (
    <section>
      <PageHeader
        eyebrow="Administrator"
        title="Refund management"
        description="Review verified-payment refund entitlements and record traceable refund installments without exceeding the amount due."
        actions={
          <Button disabled={loading} onClick={loadRefunds} variant="secondary">
            <RefreshCw size={16} aria-hidden="true" />
            Refresh
          </Button>
        }
      />

      <Card className="mb-5 flex flex-wrap items-center justify-between gap-4 p-4">
        <div>
          <p className="text-sm font-semibold text-navy-950">Refund entitlements</p>
          <p className="mt-1 text-xs text-slate-500">
            Voluntary withdrawal refunds are 70%; organizer withdrawals and event cancellations refund 100% of verified payments.
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
          Show
          <select
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-navy-950"
            onChange={(event) => {
              setLoading(true)
              setPage(1)
              setState(event.target.value)
            }}
            value={state}
          >
            <option value="current">Current entitlements</option>
            <option value="all">All entitlement versions</option>
          </select>
        </label>
      </Card>

      {error && (
        <p className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">
          {notice}
        </p>
      )}

      {loading ? (
        <p className="py-12 text-center text-sm text-slate-500">Loading refund ledger…</p>
      ) : refunds.length ? (
        <div className="space-y-4">
          {refunds.map((refund) => (
            <Card className="p-5" key={refund.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wide text-teal-700">
                    {refund.eventCode} · {refund.source.replaceAll('_', ' ')}
                  </p>
                  <h2 className="mt-1 font-bold text-navy-950">
                    {refund.teamName || 'Individual entry'} · {refund.entryStatus}
                  </h2>
                  <p className="mt-1 text-sm text-slate-600">
                    {refund.roster.map(({ name }) => name).join(', ')}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Entitlement created {formatKarachiDate(refund.festivalAt)} · version {refund.version}
                    {refund.state === 'superseded' ? ' · superseded' : ''}
                  </p>
                </div>
                <span className="rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold capitalize text-teal-800">
                  {refund.percent}% of PKR {currency.format(refund.verifiedAmountPkr)} verified
                </span>
              </div>

              <dl className="mt-5 grid gap-3 border-t border-slate-100 pt-4 text-sm sm:grid-cols-3">
                <Amount label="Total entitlement" value={refund.entitlementPkr} />
                <Amount label="Already refunded" value={refund.refundedPkr} />
                <Amount label="Remaining due" value={refund.remainingPkr} />
              </dl>

              {refund.installments.length > 0 && (
                <div className="mt-4">
                  <h3 className="text-sm font-semibold text-navy-950">Installment history</h3>
                  <ul className="mt-2 space-y-2">
                    {refund.installments.map((installment) => (
                      <li className="flex flex-wrap justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm" key={installment.id}>
                        <span className="break-all text-slate-700">
                          {installment.transactionId} · PKR {currency.format(installment.amountPkr)}
                        </span>
                        <span className="text-slate-500">{formatKarachiDate(installment.festivalAt)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {refund.state === 'current' && refund.remainingPkr > 0 && (
                <div className="mt-5 border-t border-slate-100 pt-4">
                  <h3 className="text-sm font-semibold text-navy-950">Record refund installment</h3>
                  <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
                    <label className="text-sm font-medium text-slate-700">
                      Transaction ID
                      <input
                        autoComplete="off"
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                        disabled={busyId === refund.entryId}
                        maxLength={120}
                        onChange={(event) => setTransactionIds((current) => ({
                          ...current,
                          [refund.entryId]: event.target.value,
                        }))}
                        value={transactionIds[refund.entryId] || ''}
                      />
                    </label>
                    <label className="text-sm font-medium text-slate-700">
                      Amount (PKR)
                      <input
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
                        disabled={busyId === refund.entryId}
                        inputMode="numeric"
                        max={refund.remainingPkr}
                        min="1"
                        onChange={(event) => setAmounts((current) => ({
                          ...current,
                          [refund.entryId]: event.target.value,
                        }))}
                        type="number"
                        value={amounts[refund.entryId] || ''}
                      />
                    </label>
                    <Button
                      className="self-end"
                      disabled={busyId === refund.entryId}
                      onClick={() => handleInstallment(refund)}
                    >
                      <Banknote size={16} aria-hidden="true" />
                      {busyId === refund.entryId ? 'Saving…' : 'Record'}
                    </Button>
                  </div>
                </div>
              )}
            </Card>
          ))}
        </div>
      ) : (
        <Card className="p-10 text-center">
          <Banknote className="mx-auto text-teal-700" size={26} aria-hidden="true" />
          <h2 className="mt-3 font-bold text-navy-950">No refund entitlements</h2>
          <p className="mt-1 text-sm text-slate-600">
            Refunds are created when a confirmed entry is withdrawn.
          </p>
        </Card>
      )}
      {result?.pagination?.pages > 1 && (
        <div className="mt-5 flex items-center justify-between">
          <p className="text-sm text-slate-600">
            Page {result.pagination.page} of {result.pagination.pages} · {result.pagination.total} entitlements
          </p>
          <div className="flex gap-2">
            <Button
              disabled={loading || page <= 1}
              onClick={() => {
                setLoading(true)
                setPage((current) => current - 1)
              }}
              variant="secondary"
            >
              Previous
            </Button>
            <Button
              disabled={loading || page >= result.pagination.pages}
              onClick={() => {
                setLoading(true)
                setPage((current) => current + 1)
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

function Amount({ label, value }) {
  return (
    <div>
      <dt className="text-slate-500">{label}</dt>
      <dd className="mt-1 font-semibold text-navy-950">PKR {currency.format(value)}</dd>
    </div>
  )
}

export default AdminRefundsPage

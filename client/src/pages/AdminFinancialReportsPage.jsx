import { useCallback, useEffect, useState } from 'react'
import { FileSearch, RefreshCw } from 'lucide-react'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import PageHeader from '../components/PageHeader.jsx'
import {
  fetchFinancialHistory,
  fetchFinancialReport,
} from '../services/adminReports.js'
import { formatKarachiDate } from '../utils/karachiTime.js'

const currency = new Intl.NumberFormat('en-PK', { maximumFractionDigits: 0 })
const statuses = ['confirmed', 'waitlisted', 'withdrawn', 'expired']

function getErrorMessage(error) {
  return (
    error.response?.data?.error?.message ||
    error.message ||
    'Unable to load financial reports.'
  )
}

function AdminFinancialReportsPage() {
  const [filters, setFilters] = useState({ organizerId: '', eventId: '' })
  const [report, setReport] = useState(null)
  const [historyQuery, setHistoryQuery] = useState({ entryId: '', reference: '' })
  const [history, setHistory] = useState(null)
  const [loadingReport, setLoadingReport] = useState(true)
  const [loadingHistory, setLoadingHistory] = useState(false)
  const [error, setError] = useState('')

  const loadReport = useCallback(async (nextFilters = {}) => {
    setLoadingReport(true)
    setError('')
    try {
      setReport(await fetchFinancialReport(nextFilters))
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setLoadingReport(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    fetchFinancialReport()
      .then((result) => {
        if (active) {
          setReport(result)
          setError('')
        }
      })
      .catch((requestError) => {
        if (active) setError(getErrorMessage(requestError))
      })
      .finally(() => {
        if (active) setLoadingReport(false)
      })
    return () => {
      active = false
    }
  }, [])

  async function submitFilters(event) {
    event.preventDefault()
    const query = Object.fromEntries(
      Object.entries(filters)
        .filter(([, value]) => value.trim())
        .map(([key, value]) => [key, value.trim()]),
    )
    await loadReport(query)
  }

  async function submitHistory(event) {
    event.preventDefault()
    setError('')
    setHistory(null)
    const query = historyQuery.entryId.trim()
      ? { entryId: historyQuery.entryId.trim() }
      : { reference: historyQuery.reference.trim() }
    setLoadingHistory(true)
    try {
      setHistory(await fetchFinancialHistory(query))
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setLoadingHistory(false)
    }
  }

  const totals = report?.totals

  return (
    <section>
      <PageHeader
        eyebrow="Administrator"
        title="Financial reports"
        description="Review event-level ledger totals and inspect a participant statement by entry ID or payment reference."
        actions={
          <Button
            disabled={loadingReport}
            onClick={() => loadReport(filters)}
            variant="secondary"
          >
            <RefreshCw size={16} aria-hidden="true" />
            Refresh
          </Button>
        }
      />

      {error && (
        <p className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">
          {error}
        </p>
      )}

      <Card className="mb-5 p-5">
        <h2 className="font-bold text-navy-950">Filter event report</h2>
        <p className="mt-1 text-sm text-slate-600">
          Apply organizer and event filters together. Leave both blank to report all events.
        </p>
        <form className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto]" onSubmit={submitFilters}>
          <label className="text-sm font-medium text-slate-700">
            Organizer ID
            <input
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              onChange={(event) => setFilters((current) => ({ ...current, organizerId: event.target.value }))}
              placeholder="MongoDB user ID"
              value={filters.organizerId}
            />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Event ID
            <input
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              onChange={(event) => setFilters((current) => ({ ...current, eventId: event.target.value }))}
              placeholder="MongoDB event ID"
              value={filters.eventId}
            />
          </label>
          <Button className="self-end" disabled={loadingReport} type="submit">
            <FileSearch size={16} aria-hidden="true" />
            Apply
          </Button>
        </form>
      </Card>

      {loadingReport ? (
        <p className="py-10 text-center text-sm text-slate-500">Loading financial ledger…</p>
      ) : report ? (
        <>
          <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Metric label="Verified receipts" amount={totals.verifiedReceiptsPkr} />
            <Metric label="Refunds paid" amount={totals.refundsPaidPkr} />
            <Metric label="Refunds outstanding" amount={totals.refundsOutstandingPkr} />
            <Metric label="Net cash retained" amount={totals.netCashRetainedPkr} />
          </div>
          <Card className="mb-7 overflow-x-auto p-0">
            <table className="w-full min-w-[850px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Event</th>
                  {statuses.map((status) => <th className="px-3 py-3 capitalize" key={status}>{status}</th>)}
                  <th className="px-3 py-3">Receipts</th>
                  <th className="px-3 py-3">Refunds paid</th>
                  <th className="px-3 py-3">Refunds due</th>
                  <th className="px-3 py-3">Net retained</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.reports.map((item) => (
                  <tr key={item.event.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-navy-950">{item.event.eventCode} · {item.event.title}</p>
                      <p className="mt-1 text-xs text-slate-500">{item.event.id}</p>
                    </td>
                    {statuses.map((status) => <td className="px-3 py-3" key={status}>{item.entryCounts[status]}</td>)}
                    <td className="px-3 py-3">{money(item.verifiedReceiptsPkr)}</td>
                    <td className="px-3 py-3">{money(item.refundsPaidPkr)}</td>
                    <td className="px-3 py-3">{money(item.refundsOutstandingPkr)}</td>
                    <td className="px-3 py-3 font-semibold">{money(item.netCashRetainedPkr)}</td>
                  </tr>
                ))}
                {!report.reports.length && (
                  <tr><td className="px-4 py-8 text-center text-slate-500" colSpan={9}>No events match these filters.</td></tr>
                )}
              </tbody>
              {report.reports.length > 0 && (
                <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-semibold text-navy-950">
                  <tr>
                    <td className="px-4 py-3">All matching events</td>
                    {statuses.map((status) => <td className="px-3 py-3" key={status}>{totals.entryCounts[status]}</td>)}
                    <td className="px-3 py-3">{money(totals.verifiedReceiptsPkr)}</td>
                    <td className="px-3 py-3">{money(totals.refundsPaidPkr)}</td>
                    <td className="px-3 py-3">{money(totals.refundsOutstandingPkr)}</td>
                    <td className="px-3 py-3">{money(totals.netCashRetainedPkr)}</td>
                  </tr>
                </tfoot>
              )}
            </table>
          </Card>
        </>
      ) : null}

      <PageHeader
        eyebrow="Financial history"
        title="Participant statement lookup"
        description="Search by exactly one entry ID or normalized payment reference."
      />
      <Card className="p-5">
        <form className="grid gap-3 sm:grid-cols-[1fr_auto_1fr_auto]" onSubmit={submitHistory}>
          <label className="text-sm font-medium text-slate-700">
            Entry ID
            <input
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              disabled={Boolean(historyQuery.reference.trim())}
              onChange={(event) => setHistoryQuery((current) => ({ ...current, entryId: event.target.value }))}
              value={historyQuery.entryId}
            />
          </label>
          <span className="self-end pb-2 text-center text-xs text-slate-500">or</span>
          <label className="text-sm font-medium text-slate-700">
            Payment reference
            <input
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              disabled={Boolean(historyQuery.entryId.trim())}
              onChange={(event) => setHistoryQuery((current) => ({ ...current, reference: event.target.value }))}
              value={historyQuery.reference}
            />
          </label>
          <Button className="self-end" disabled={loadingHistory || (!historyQuery.entryId.trim() && !historyQuery.reference.trim())} type="submit">
            <FileSearch size={16} aria-hidden="true" />
            {loadingHistory ? 'Searching…' : 'Find'}
          </Button>
        </form>
      </Card>

      {history && <FinancialHistory history={history} />}
    </section>
  )
}

function FinancialHistory({ history }) {
  const { invoice, refund } = history
  return (
    <div className="mt-4 space-y-4">
      <Card className="p-5">
        <p className="text-xs font-bold uppercase tracking-wide text-teal-700">{history.event.eventCode} · {history.event.title}</p>
        <h2 className="mt-1 font-bold text-navy-950">{history.entry.teamName || 'Individual entry'}</h2>
        <p className="mt-1 break-all text-xs text-slate-500">Entry {history.entry.id} · {history.entry.status}</p>
        <dl className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Amount label="Original fee" value={invoice.baseFeePkr} />
          <Amount label={`Discount (${invoice.discountPercent}%)`} value={invoice.discountPkr} />
          <Amount label="Final charge" value={invoice.amountDuePkr} />
          <Amount label="Verified amount" value={invoice.verifiedAmountPkr} />
          <Amount label="Outstanding balance" value={invoice.balancePkr} />
          <Amount label="Refund entitlement" value={refund?.totalEntitlementPkr || 0} />
          <Amount label="Refund installments paid" value={refund?.refundedPkr || 0} />
          <Amount label="Remaining refund due" value={refund?.remainingPkr || 0} />
        </dl>
      </Card>

      <Card className="p-5">
        <h3 className="font-bold text-navy-950">Payment history</h3>
        {history.payments.length ? (
          <ul className="mt-3 divide-y divide-slate-100">
            {history.payments.map((payment) => (
              <li className="flex flex-wrap justify-between gap-3 py-3 text-sm" key={payment.id}>
                <div>
                  <p className="font-semibold text-navy-950">{payment.reference} · {payment.status} · {money(payment.amountPkr)}</p>
                  <p className="mt-1 text-xs text-slate-500">Submitted {formatKarachiDate(payment.submittedAt)}</p>
                  {payment.decision && <p className="mt-1 text-xs text-slate-600">{payment.decision.outcome} by {payment.decision.actor.name}{payment.decision.reason ? ` · ${payment.decision.reason}` : ''}</p>}
                </div>
                {payment.decision && <time className="text-xs text-slate-500">{formatKarachiDate(payment.decision.festivalAt)}</time>}
              </li>
            ))}
          </ul>
        ) : <p className="mt-2 text-sm text-slate-500">No payment submissions.</p>}
      </Card>

      <Card className="p-5">
        <h3 className="font-bold text-navy-950">Refund history</h3>
        {refund?.entitlements?.length ? (
          <ul className="mt-3 space-y-2 text-sm">
            {refund.entitlements.map((item) => (
              <li className="rounded-lg bg-slate-50 p-3" key={item.id}>
                Version {item.version} · {item.source.replaceAll('_', ' ')} · {item.state} · {money(item.entitlementPkr)} entitlement
                <p className="mt-1 text-xs text-slate-500">{formatKarachiDate(item.festivalAt)} · {item.percent}% of {money(item.verifiedAmountPkr)}</p>
              </li>
            ))}
            {refund.installments.map((item) => (
              <li className="flex flex-wrap justify-between gap-2 rounded-lg border border-slate-100 p-3" key={item.id}>
                <span>{item.transactionId} · {money(item.amountPkr)}</span>
                <time className="text-xs text-slate-500">{formatKarachiDate(item.festivalAt)}</time>
              </li>
            ))}
          </ul>
        ) : <p className="mt-2 text-sm text-slate-500">No refund entitlements.</p>}
      </Card>
    </div>
  )
}

function Metric({ label, amount }) {
  return (
    <Card className="p-4">
      <p className="text-sm text-slate-500">{label}</p>
      <p className="mt-1 text-xl font-bold text-navy-950">{money(amount)}</p>
    </Card>
  )
}

function Amount({ label, value }) {
  return (
    <div>
      <dt className="text-sm text-slate-500">{label}</dt>
      <dd className="mt-1 font-semibold text-navy-950">{money(value)}</dd>
    </div>
  )
}

function money(amount) {
  return `PKR ${currency.format(amount || 0)}`
}

export default AdminFinancialReportsPage

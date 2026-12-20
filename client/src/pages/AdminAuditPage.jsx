import { useCallback, useEffect, useState } from 'react'
import { ClipboardList, RefreshCw } from 'lucide-react'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import PageHeader from '../components/PageHeader.jsx'
import { fetchAuditRecords } from '../services/adminReports.js'
import { formatKarachiDate } from '../utils/karachiTime.js'

function getErrorMessage(error) {
  return (
    error.response?.data?.error?.message ||
    error.message ||
    'Unable to load audit records.'
  )
}

function AdminAuditPage() {
  const [filters, setFilters] = useState({ eventId: '', action: '' })
  const [appliedFilters, setAppliedFilters] = useState({})
  const [result, setResult] = useState(null)
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadRecords = useCallback(async (query = {}, requestedPage = page) => {
    setLoading(true)
    setError('')
    try {
      setResult(await fetchAuditRecords({ ...query, page: requestedPage, limit: 30 }))
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setLoading(false)
    }
  }, [page])

  useEffect(() => {
    let active = true
    fetchAuditRecords({ ...appliedFilters, page, limit: 30 })
      .then((records) => {
        if (active) {
          setResult(records)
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
  }, [appliedFilters, page])

  function submit(event) {
    event.preventDefault()
    setLoading(true)
    const nextFilters = {
      ...(filters.eventId.trim() ? { eventId: filters.eventId.trim() } : {}),
      ...(filters.action ? { action: filters.action } : {}),
    }
    setPage(1)
    setAppliedFilters(nextFilters)
  }

  return (
    <section>
      <PageHeader
        eyebrow="Administrator"
        title="Audit history"
        description="Trace scheduling, payments, refunds, cancellations and appeal decisions with their actor, festival time and before/after state."
        actions={
          <Button disabled={loading} onClick={() => loadRecords(appliedFilters, page)} variant="secondary">
            <RefreshCw size={16} aria-hidden="true" />
            Refresh
          </Button>
        }
      />

      <Card className="mb-5 p-5">
        <form className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]" onSubmit={submit}>
          <label className="text-sm font-medium text-slate-700">
            Event ID
            <input
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"
              onChange={(event) => setFilters((current) => ({ ...current, eventId: event.target.value }))}
              placeholder="All events"
              value={filters.eventId}
            />
          </label>
          <label className="text-sm font-medium text-slate-700">
            Action
            <select
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
              onChange={(event) => setFilters((current) => ({ ...current, action: event.target.value }))}
              value={filters.action}
            >
              <option value="">All actions</option>
              {(result?.actions || []).map((action) => (
                <option key={action} value={action}>{action.replaceAll('_', ' ')}</option>
              ))}
            </select>
          </label>
          <Button className="self-end" disabled={loading} type="submit">
            <ClipboardList size={16} aria-hidden="true" />
            Apply
          </Button>
        </form>
      </Card>

      {error && (
        <p className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">
          {error}
        </p>
      )}

      {loading ? (
        <p className="py-10 text-center text-sm text-slate-500">Loading audit history…</p>
      ) : result?.records?.length ? (
        <div className="space-y-3">
          {result.records.map((record) => (
            <Card className="p-5" key={record.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wide text-teal-700">
                    {record.event?.eventCode || 'Festival'} · {record.action.replaceAll('_', ' ')}
                  </p>
                  <h2 className="mt-1 font-semibold text-navy-950">
                    {record.actor.name}
                    {record.actor.email ? ` · ${record.actor.email}` : ''}
                  </h2>
                  <p className="mt-1 break-all text-xs text-slate-500">
                    {record.relatedModel} {record.relatedRecord}
                  </p>
                </div>
                <time className="text-sm text-slate-500">{formatKarachiDate(record.festivalAt)}</time>
              </div>
              <div className="mt-4 grid gap-3 border-t border-slate-100 pt-4 md:grid-cols-2">
                <Snapshot label="Before" value={record.before} />
                <Snapshot label="After" value={record.after} />
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <Card className="p-10 text-center">
          <ClipboardList className="mx-auto text-teal-700" size={26} aria-hidden="true" />
          <h2 className="mt-3 font-bold text-navy-950">No audit records found</h2>
          <p className="mt-1 text-sm text-slate-600">Try a different event or action filter.</p>
        </Card>
      )}

      {result?.pagination?.pages > 1 && (
        <div className="mt-5 flex items-center justify-between">
          <p className="text-sm text-slate-600">
            Page {result.pagination.page} of {result.pagination.pages} · {result.pagination.total} records
          </p>
          <div className="flex gap-2">
            <Button disabled={loading || page <= 1} onClick={() => { setLoading(true); setPage((current) => current - 1) }} variant="secondary">Previous</Button>
            <Button disabled={loading || page >= result.pagination.pages} onClick={() => { setLoading(true); setPage((current) => current + 1) }} variant="secondary">Next</Button>
          </div>
        </div>
      )}
    </section>
  )
}

function Snapshot({ label, value }) {
  return (
    <div>
      <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
      <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
        {value == null ? '—' : JSON.stringify(value, null, 2)}
      </pre>
    </div>
  )
}

export default AdminAuditPage

import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import PageHeader from '../components/PageHeader.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import { fetchEvents } from '../services/events.js'
import { fetchOwnedEventEntries, withdrawEntry } from '../services/task2.js'
import useAuth from '../contexts/useAuth.js'

function OrganizerEntriesPage() {
  const { eventId } = useParams()
  const { user } = useAuth()
  const [events, setEvents] = useState([])
  const [selectedId, setSelectedId] = useState(eventId || '')
  const [report, setReport] = useState(null)
  const [reasonEntry, setReasonEntry] = useState(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    let active = true
    fetchEvents({ limit: 100 })
      .then(({ events: eventList }) => {
        if (!active) return null
        const ownedEvents = eventList.filter(
          (event) => String(event.createdBy?._id || event.createdBy) === String(user?._id || user?.id),
        )
        setEvents(ownedEvents)
        const nextId = eventId || selectedId || ownedEvents[0]?._id || ''
        if (nextId !== selectedId) setSelectedId(nextId)
        if (!nextId) {
          setReport(null)
          return null
        }
        return fetchOwnedEventEntries(nextId)
      })
      .then((result) => {
        if (active && result) setReport(result)
      })
      .catch((requestError) => {
        if (active) {
          setError(
            requestError.response?.data?.error?.message ||
              'Unable to load owned-event enrollment.',
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [eventId, selectedId, user?._id, user?.id])

  async function refresh() {
    try {
      setReport(await fetchOwnedEventEntries(selectedId))
    } catch (requestError) {
      setError(
        requestError.response?.data?.error?.message ||
          'Unable to refresh enrollment.',
      )
    }
  }

  async function confirmWithdrawal(event) {
    if (!reason.trim()) {
      setError('A reason is required for organizer withdrawals.')
      return
    }
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const result = await withdrawEntry(event._id, reason.trim())
      setReasonEntry(null)
      setReason('')
      setMessage(
        result.refund
          ? `Entry withdrawn. A 100% verified-payment refund entitlement of PKR ${result.refund.entitlementPkr.toLocaleString('en-PK')} was created; PKR ${result.refund.remainingPkr.toLocaleString('en-PK')} remains due.`
          : 'Entry withdrawn; eligible waiting claims were settled. No paid invoice was attached to this entry.',
      )
      await refresh()
    } catch (requestError) {
      setError(
        requestError.response?.data?.error?.message ||
          'Unable to withdraw this entry.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <section>
      <PageHeader
        eyebrow="Organizer"
        title="Event enrollment"
        description="Review enrollment only for events you own, including queue priority and current allowance blockers."
        actions={<Link className="text-sm font-semibold text-teal-700" to="/manage/events">Manage events</Link>}
      />
      {error && <p className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">{error}</p>}
      {message && <p className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">{message}</p>}
      {loading ? (
        <p className="py-12 text-center text-sm text-slate-500">Loading owned event entries…</p>
      ) : (
        <>
          <label className="mb-5 block max-w-xl text-sm font-medium text-slate-700">
            Choose an owned event
            <select
              className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5"
              onChange={(event) => {
                setReport(null)
                setLoading(true)
                setError('')
                setSelectedId(event.target.value)
              }}
              value={selectedId}
            >
              {events.map((event) => <option key={event._id} value={event._id}>{event.eventCode} · {event.title}</option>)}
            </select>
          </label>
          {!report ? (
            <Card className="p-6 text-sm text-slate-600">No owned events are available.</Card>
          ) : (
            <>
              <Card className="mb-5 grid gap-4 p-5 sm:grid-cols-4">
                <div><p className="text-xs uppercase text-slate-500">Event</p><p className="mt-1 font-bold text-navy-950">{report.event.eventCode} · {report.event.title}</p></div>
                <div><p className="text-xs uppercase text-slate-500">Capacity</p><p className="mt-1 font-bold text-navy-950">{report.event.capacity}</p></div>
                <div><p className="text-xs uppercase text-slate-500">Occupancy / vacancies</p><p className="mt-1 font-bold text-navy-950">{report.summary.occupancy} / {report.summary.vacancies}</p></div>
                <div><p className="text-xs uppercase text-slate-500">Queue size</p><p className="mt-1 font-bold text-navy-950">{report.summary.queueSize}</p></div>
              </Card>
              {report.entries.length ? (
                <div className="space-y-3">
                  {report.entries.map((entry) => (
                    <Card className="p-5" key={entry._id}>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                          {entry.status === 'waitlisted' && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700">Queue #{entry.queuePosition}</span>}
                          <span className="font-mono text-xs text-slate-500">{entry._id}</span>
                          <StatusBadge state={entry.status} />
                          <span className="text-sm text-slate-600">Division {entry.priorityDivision}</span>
                        </div>
                        {['confirmed', 'waitlisted'].includes(entry.status) && (
                          <Button onClick={() => { setReasonEntry(entry); setReason(''); setError('') }} variant="danger">Withdraw entry</Button>
                        )}
                      </div>
                      {entry.teamName && <p className="mt-3 font-semibold text-navy-950">{entry.teamName} · Captain: {entry.captainSnapshot?.name}</p>}
                      <div className="mt-3 grid gap-2 sm:grid-cols-2">
                        {entry.roster.map((member) => (
                          <div className="rounded-lg bg-slate-50 p-3 text-sm" key={member.participant}>
                            <p className="font-semibold text-navy-950">{member.name} · Division {member.academicDivision}</p>
                            <p className="break-all text-slate-500">{member.email}</p>
                            {entry.blockers?.some((blocker) => String(blocker.participant) === String(member.participant)) && (
                              <p className="mt-1 text-xs font-semibold text-rose-700">Blocks promotion: {entry.blockers.find((blocker) => String(blocker.participant) === String(member.participant)).confirmedEntries}/3 confirmed entries</p>
                            )}
                          </div>
                        ))}
                      </div>
                      {reasonEntry?._id === entry._id && (
                        <form className="mt-4 rounded-xl border border-rose-100 bg-rose-50 p-4" onSubmit={(event) => { event.preventDefault(); confirmWithdrawal(entry) }}>
                          <label className="block text-sm font-semibold text-rose-900">
                            Required withdrawal reason
                            <span className="mt-1 block font-normal text-rose-800">
                              Organizer withdrawals refund 100% of verified payments. Unverified submissions do not count.
                            </span>
                            <textarea className="mt-2 w-full rounded-lg border border-rose-200 bg-white p-3 text-sm" maxLength={500} onChange={(event) => setReason(event.target.value)} required rows={2} value={reason} />
                          </label>
                          <div className="mt-3 flex gap-2">
                            <Button disabled={busy || !reason.trim()} type="submit" variant="danger">{busy ? 'Withdrawing…' : 'Confirm withdrawal'}</Button>
                            <Button onClick={() => setReasonEntry(null)} variant="secondary">Cancel</Button>
                          </div>
                        </form>
                      )}
                    </Card>
                  ))}
                </div>
              ) : <Card className="p-6 text-sm text-slate-600">No entries have been submitted for this event.</Card>}
            </>
          )}
        </>
      )}
    </section>
  )
}

export default OrganizerEntriesPage

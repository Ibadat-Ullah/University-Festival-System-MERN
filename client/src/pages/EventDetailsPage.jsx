import { useEffect, useState } from 'react'
import { ArrowLeft, CalendarDays, MapPin, Users } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import PageHeader from '../components/PageHeader.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import useAuth from '../contexts/useAuth.js'
import { cancelEvent, fetchEvent } from '../services/events.js'
import {
  fetchMyEntries,
  fetchMyTeams,
  fetchRegistrationSummary,
  registerForEvent,
  submitTeamEntry,
  withdrawEntry,
} from '../services/task2.js'
import { formatKarachiDate } from '../utils/karachiTime.js'

function EventDetailsPage() {
  const { eventId } = useParams()
  const { user } = useAuth()
  const [event, setEvent] = useState(null)
  const [registrationSummary, setRegistrationSummary] = useState(null)
  const [myEntries, setMyEntries] = useState([])
  const [myTeams, setMyTeams] = useState([])
  const [remainingAllowance, setRemainingAllowance] = useState(null)
  const [selectedTeam, setSelectedTeam] = useState('')
  const [actionBusy, setActionBusy] = useState(false)
  const [actionMessage, setActionMessage] = useState('')
  const [actionError, setActionError] = useState('')
  const [cancellationReason, setCancellationReason] = useState('')
  const [cancellationKey, setCancellationKey] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    async function loadDetails() {
      try {
        const eventResult = await fetchEvent(eventId)
        const [summary, entriesResult, teamsResult] = await Promise.all([
          eventResult.status === 'published'
            ? fetchRegistrationSummary(eventId)
            : Promise.resolve(null),
          user?.role === 'participant' ? fetchMyEntries() : Promise.resolve(null),
          user?.role === 'participant' ? fetchMyTeams() : Promise.resolve([]),
        ])
        if (!active) return
        setEvent(eventResult)
        setRegistrationSummary(summary)
        setMyEntries(entriesResult?.entries || [])
        setRemainingAllowance(entriesResult?.remainingAllowance ?? null)
        setMyTeams(teamsResult || [])
      } catch (requestError) {
        if (active) {
          setError(
            requestError.response?.data?.error?.message ||
              'Unable to load event and registration details.',
          )
        }
      } finally {
        if (active) setLoading(false)
      }
    }
    loadDetails()
    return () => {
      active = false
    }
  }, [eventId, user?.role])

  const existingEntry = myEntries.find(
    (entry) =>
      String(entry.event) === String(eventId) &&
      ['confirmed', 'waitlisted'].includes(entry.status) &&
      (entry.roster || []).some(
        (member) => String(member.participant) === String(user?._id || user?.id),
      ),
  )
  const matchingTeams = myTeams.filter(
    (team) => String(team.event) === String(eventId),
  )
  const canWithdrawExistingEntry = existingEntry && (
    existingEntry.entrantType === 'individual'
      ? String(existingEntry.roster?.[0]?.participant) === String(user?._id || user?.id)
      : String(existingEntry.captain) === String(user?._id || user?.id)
  )

  async function handleRegister() {
    setActionBusy(true)
    setActionError('')
    setActionMessage('')
    try {
      if (event.format === 'Workshop') {
        await registerForEvent(eventId)
      } else {
        await submitTeamEntry(eventId, selectedTeam)
      }
      const [summary, entriesResult, teamsResult] = await Promise.all([
        fetchRegistrationSummary(eventId),
        fetchMyEntries(),
        fetchMyTeams(),
      ])
      setRegistrationSummary(summary)
      setMyEntries(entriesResult.entries)
      setRemainingAllowance(entriesResult.remainingAllowance)
      setMyTeams(teamsResult)
      setActionMessage('Your registration has been submitted.')
    } catch (requestError) {
      setActionError(
        requestError.response?.data?.error?.message ||
          'Unable to submit your registration.',
      )
    } finally {
      setActionBusy(false)
    }
  }

  async function handleWithdraw() {
    if (!existingEntry || !window.confirm(`Withdraw your entry for ${event.eventCode}? Voluntary withdrawal refunds 70% of verified payments; pending submissions and any outstanding invoice balance will be voided.`)) return
    setActionBusy(true)
    setActionError('')
    setActionMessage('')
    try {
      await withdrawEntry(existingEntry._id)
      const [summary, entriesResult, teamsResult] = await Promise.all([
        fetchRegistrationSummary(eventId),
        fetchMyEntries(),
        fetchMyTeams(),
      ])
      setRegistrationSummary(summary)
      setMyEntries(entriesResult.entries)
      setRemainingAllowance(entriesResult.remainingAllowance)
      setMyTeams(teamsResult)
      setActionMessage('Your entry was withdrawn.')
    } catch (requestError) {
      setActionError(
        requestError.response?.data?.error?.message ||
          'Unable to withdraw your entry.',
      )
    } finally {
      setActionBusy(false)
    }
  }

  async function handleCancelEvent(submitEvent) {
    submitEvent.preventDefault()
    if (
      !window.confirm(
        `Permanently cancel ${event.eventCode}? This action cannot be undone.`,
      )
    ) {
      return
    }
    setActionBusy(true)
    setActionError('')
    setActionMessage('')
    const idempotencyKey = cancellationKey || crypto.randomUUID()
    setCancellationKey(idempotencyKey)
    try {
      const updatedEvent = await cancelEvent(eventId, {
        reason: cancellationReason,
        idempotencyKey,
      })
      setEvent(updatedEvent)
      setRegistrationSummary(null)
      setActionMessage('The event was cancelled and its entrants have been notified.')
    } catch (requestError) {
      setActionError(
        requestError.response?.data?.error?.message ||
          'Unable to cancel this event.',
      )
    } finally {
      setActionBusy(false)
    }
  }

  if (loading) {
    return (
      <p className="py-12 text-center text-sm text-slate-500">
        Loading event details…
      </p>
    )
  }

  if (error || !event) {
    return (
      <section>
        <p
          className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          role="alert"
        >
          {error || 'Event not found.'}
        </p>
        <Link
          className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-teal-700"
          to="/events"
        >
          <ArrowLeft size={16} aria-hidden="true" /> Back to events
        </Link>
      </section>
    )
  }

  return (
    <section>
      <Link
        className="mb-5 inline-flex items-center gap-2 text-sm font-semibold text-teal-700 hover:text-teal-800"
        to="/events"
      >
        <ArrowLeft size={16} aria-hidden="true" /> All events
      </Link>
      <PageHeader
        eyebrow={`${event.eventCode} · ${event.format}`}
        title={event.title}
        description={event.description}
        actions={<StatusBadge state={event.status === 'cancelled' ? 'Cancelled' : event.state} />}
      />
      {event.status === 'cancelled' && event.cancellationRecord && (
        <Card className="mb-5 border border-rose-200 bg-rose-50 p-5" role="status">
          <h2 className="font-bold text-rose-900">Event cancelled</h2>
          <p className="mt-2 text-sm leading-6 text-rose-900">
            {event.cancellationRecord.reason}
          </p>
          <p className="mt-2 text-xs text-rose-800">
            Recorded {formatKarachiDate(event.cancellationRecord.festivalAt)} Pakistan time.
          </p>
          {actionMessage && (
            <p className="mt-3 text-sm font-medium text-emerald-800" role="status">
              {actionMessage}
            </p>
          )}
        </Card>
      )}
      {user?.role === 'admin' &&
        event.status === 'published' &&
        event.attendanceState === 'not_open' && (
          <Card className="mb-5 border border-amber-200 p-5">
            <h2 className="font-bold text-navy-950">Cancel this event</h2>
            <p className="mt-1 text-sm leading-6 text-slate-600">
              Cancellation is permanent. Active entries will be withdrawn, pending invitations and payments will be voided, and verified payments become refundable.
            </p>
            <form className="mt-4 space-y-3" onSubmit={handleCancelEvent}>
              <label className="block text-sm font-medium text-slate-700" htmlFor="event-cancellation-reason">
                Reason
                <textarea
                  className="mt-2 min-h-24 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  id="event-cancellation-reason"
                  maxLength={500}
                  minLength={5}
                  onChange={(change) => {
                    setCancellationReason(change.target.value)
                    setCancellationKey('')
                  }}
                  required
                  value={cancellationReason}
                />
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  disabled={actionBusy || cancellationReason.trim().length < 5}
                  type="submit"
                  variant="danger"
                >
                  {actionBusy ? 'Cancelling…' : 'Cancel event permanently'}
                </Button>
                {actionMessage && <p className="text-sm text-emerald-700" role="status">{actionMessage}</p>}
              </div>
              {actionError && <p className="text-sm text-rose-700" role="alert">{actionError}</p>}
            </form>
          </Card>
        )}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(16rem,0.8fr)]">
        <Card className="p-6 sm:p-8">
          <h2 className="text-lg font-bold text-navy-950">Event information</h2>
          <dl className="mt-6 grid gap-5 sm:grid-cols-2">
            <div>
              <dt className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <CalendarDays size={15} aria-hidden="true" /> Registration opens
              </dt>
              <dd className="mt-2 font-semibold text-navy-950">
                {formatKarachiDate(event.startsAt)}
              </dd>
            </div>
            <div>
              <dt className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <CalendarDays size={15} aria-hidden="true" /> Registration closes
              </dt>
              <dd className="mt-2 font-semibold text-navy-950">
                {formatKarachiDate(event.endsAt)}
              </dd>
            </div>
            <div>
              <dt className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <MapPin size={15} aria-hidden="true" /> Venue
              </dt>
              <dd className="mt-2 font-semibold text-navy-950">
                {event.programState === 'scheduled'
                  ? `${event.venueRef?.code ? `${event.venueRef.code} · ` : ''}${event.venueRef?.name || 'Venue unavailable'}`
                  : 'Unscheduled'}
              </dd>
            </div>
            <div>
              <dt className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <CalendarDays size={15} aria-hidden="true" /> Festival session
              </dt>
              <dd className="mt-2 font-semibold text-navy-950">
                {event.programState === 'scheduled'
                  ? `${formatKarachiDate(event.sessionStartsAt)} – ${formatKarachiDate(event.sessionEndsAt)}`
                  : 'Unscheduled'}
              </dd>
            </div>
            <div>
              <dt className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <Users size={15} aria-hidden="true" /> Capacity
              </dt>
              <dd className="mt-2 font-semibold text-navy-950">
                {event.capacity} participants
              </dd>
            </div>
          </dl>
        </Card>
        <Card className="bg-navy-950 p-6 text-white">
          <p className="text-xs font-semibold uppercase tracking-wide text-teal-300">
            Entry fee
          </p>
          <p className="mt-2 text-3xl font-bold">
            PKR {event.feePkr.toLocaleString('en-PK')}
          </p>
          <p className="mt-5 border-t border-white/10 pt-4 text-sm leading-6 text-slate-300">
            Schedule times follow Asia/Karachi festival time.
          </p>
          {event.createdBy?.name && (
            <p className="mt-4 text-sm text-slate-300">
              Hosted by <span className="font-semibold text-white">{event.createdBy.name}</span>
            </p>
          )}
        </Card>
      </div>
      {registrationSummary && (
        <Card className="mt-5 p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold text-navy-950">Registration availability</h2>
              <p className="mt-1 text-sm text-slate-600">
                {registrationSummary.registrationStatus === 'open'
                  ? 'Registration is open according to the festival clock.'
                  : registrationSummary.registrationStatus === 'upcoming'
                    ? 'Registration has not opened yet.'
                    : 'Registration has closed.'}
              </p>
            </div>
            <StatusBadge state={{ upcoming: 'Upcoming', open: 'Open', closed: 'Closed' }[registrationSummary.registrationStatus]} />
          </div>
          <dl className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div><dt className="text-xs uppercase text-slate-500">Capacity</dt><dd className="mt-1 font-bold text-navy-950">{registrationSummary.capacity}</dd></div>
            <div><dt className="text-xs uppercase text-slate-500">Occupancy</dt><dd className="mt-1 font-bold text-navy-950">{registrationSummary.occupancy}</dd></div>
            <div><dt className="text-xs uppercase text-slate-500">Vacancies</dt><dd className="mt-1 font-bold text-navy-950">{registrationSummary.vacancies}</dd></div>
            <div><dt className="text-xs uppercase text-slate-500">Waiting list</dt><dd className="mt-1 font-bold text-navy-950">{registrationSummary.queueSize}</dd></div>
          </dl>
          {user?.role === 'participant' && (
            <div className="mt-5 border-t border-slate-100 pt-5">
              {actionError && <p className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800" role="alert">{actionError}</p>}
              {actionMessage && <p className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800" role="status">{actionMessage}</p>}
              {existingEntry ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-slate-700">
                    Your entry is <strong>{existingEntry.status}</strong>.
                    {remainingAllowance !== null && <> Remaining festival allowance: <strong>{remainingAllowance}</strong>.</>}
                  </p>
                  {canWithdrawExistingEntry && registrationSummary.registrationOpen && (
                    <Button disabled={actionBusy} onClick={handleWithdraw} variant="danger">
                      {actionBusy ? 'Updating…' : 'Withdraw entry'}
                    </Button>
                  )}
                </div>
              ) : registrationSummary.registrationOpen ? (
                event.format === 'Workshop' ? (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-sm text-slate-600">
                      Remaining festival allowance: <strong>{remainingAllowance ?? '—'}</strong>
                    </p>
                    <Button disabled={actionBusy} onClick={handleRegister}>
                      {actionBusy ? 'Submitting…' : 'Register for workshop'}
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                    <label className="block flex-1 text-sm font-medium text-slate-700">
                      Team to enter
                      <select
                        className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5"
                        onChange={(selection) => setSelectedTeam(selection.target.value)}
                        value={selectedTeam}
                      >
                        <option value="">Select an eligible team</option>
                        {matchingTeams.filter((team) => String(team.captain) === String(user?._id || user?.id) && team.members.length >= 2 && !team.rosterLocked).map((team) => (
                          <option key={team._id} value={team._id}>{team.name} · {team.members.length} members</option>
                        ))}
                      </select>
                    </label>
                    <Button disabled={!selectedTeam || actionBusy} onClick={handleRegister}>
                      {actionBusy ? 'Submitting…' : 'Submit team entry'}
                    </Button>
                    <Link className="pb-2 text-sm font-semibold text-teal-700" to={`/my-teams?eventId=${eventId}`}>
                      Create or manage team
                    </Link>
                  </div>
                )
              ) : (
                <p className="text-sm text-slate-600">This event is not accepting registrations now.</p>
              )}
              {event.format === 'Competition' && registrationSummary.registrationOpen && !matchingTeams.length && (
                <p className="mt-3 text-sm text-slate-600">
                  Create a team before entering this competition. <Link className="font-semibold text-teal-700" to={`/my-teams?eventId=${eventId}`}>Manage teams</Link>
                </p>
              )}
            </div>
          )}
        </Card>
      )}
    </section>
  )
}

export default EventDetailsPage

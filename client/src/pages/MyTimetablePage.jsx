import { useEffect, useState } from 'react'
import { CalendarDays, MapPin, RefreshCw } from 'lucide-react'
import { Link } from 'react-router-dom'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import PageHeader from '../components/PageHeader.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import { fetchMyTimetable } from '../services/program.js'
import { formatKarachiDate } from '../utils/karachiTime.js'

function formatDay(day) {
  if (!day) return ''
  return new Intl.DateTimeFormat('en-PK', {
    timeZone: 'Asia/Karachi',
    dateStyle: 'full',
  }).format(new Date(`${day}T12:00:00+05:00`))
}

function TimetableEntry({ entry, unscheduled = false }) {
  const { event } = entry
  const hasSession = event.programState === 'scheduled'
  return (
    <Card className="p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              className="font-bold text-navy-950 hover:text-teal-700"
              to={`/events/${event._id}`}
            >
              {event.eventCode} · {event.title}
            </Link>
            <StatusBadge state={entry.status} />
            {unscheduled && (
              <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">
                Unscheduled
              </span>
            )}
          </div>
          <p className="mt-2 text-sm text-slate-600">
            {event.format}{entry.teamName ? ` · ${entry.teamName}` : ''}
          </p>
          {hasSession ? (
            <dl className="mt-3 grid gap-2 text-sm text-slate-600 sm:grid-cols-2">
              <div className="flex items-start gap-2">
                <CalendarDays className="mt-0.5 shrink-0 text-teal-700" size={16} aria-hidden="true" />
                <div>
                  <dt className="sr-only">Festival day and session time</dt>
                  <dd>{formatDay(event.programDay)}</dd>
                  <dd className="mt-1">
                    {formatKarachiDate(event.sessionStartsAt)} – {formatKarachiDate(event.sessionEndsAt)}
                  </dd>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <MapPin className="mt-0.5 shrink-0 text-teal-700" size={16} aria-hidden="true" />
                <div>
                  <dt className="sr-only">Venue</dt>
                  <dd>{event.venue?.code} · {event.venue?.name}</dd>
                </div>
              </div>
            </dl>
          ) : (
            <p className="mt-3 text-sm text-amber-800">
              The organizer has not allocated a venue or session time yet.
            </p>
          )}
        </div>
        <Link
          className="shrink-0 text-sm font-semibold text-teal-700 hover:text-teal-800"
          to={`/events/${event._id}`}
        >
          Event details
        </Link>
      </div>
    </Card>
  )
}

function EntrySection({ title, entries, unscheduled = false, emptyMessage }) {
  return (
    <section aria-label={title}>
      <h2 className="mb-4 text-xl font-bold text-navy-950">{title}</h2>
      {entries.length ? (
        <div className="space-y-3">
          {entries.map((entry) => (
            <TimetableEntry
              entry={entry}
              key={entry.entryId}
              unscheduled={unscheduled}
            />
          ))}
        </div>
      ) : (
        <Card className="p-5 text-sm text-slate-600">{emptyMessage}</Card>
      )}
    </section>
  )
}

function MyTimetablePage() {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)

  useEffect(() => {
    let active = true
    let requestSequence = 0
    const loadTimetable = () => {
      const currentRequest = ++requestSequence
      fetchMyTimetable()
        .then((result) => {
          if (active && currentRequest === requestSequence) {
            setData(result)
            setError('')
          }
        })
        .catch((requestError) => {
          if (active && currentRequest === requestSequence) {
            setError(
              requestError.response?.data?.error?.message ||
                'Unable to refresh your festival timetable.',
            )
          }
        })
        .finally(() => {
          if (active && currentRequest === requestSequence) {
            setLoading(false)
            setRefreshing(false)
          }
        })
    }
    loadTimetable()
    const interval = window.setInterval(loadTimetable, 60_000)
    const handleFocus = () => loadTimetable()
    window.addEventListener('focus', handleFocus)
    return () => {
      active = false
      window.clearInterval(interval)
      window.removeEventListener('focus', handleFocus)
    }
  }, [refreshKey])

  return (
    <section>
      <PageHeader
        eyebrow="Participant"
        title="My timetable"
        description="Confirmed sessions are ordered by festival day and start time. Waiting-list entries and confirmed events awaiting allocation are shown separately."
        actions={
          <Button
            disabled={loading || refreshing}
            onClick={() => {
              setRefreshing(true)
              setRefreshKey((current) => current + 1)
            }}
            variant="secondary"
          >
            <RefreshCw size={16} aria-hidden="true" />
            {refreshing ? 'Refreshing…' : 'Refresh timetable'}
          </Button>
        }
      />
      {error && (
        <p className="mb-5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">
          {error}
        </p>
      )}
      {loading ? (
        <p className="py-12 text-center text-sm text-slate-500">Loading your timetable…</p>
      ) : (
        <div className="space-y-8">
          <EntrySection
            title="Confirmed sessions"
            entries={data?.confirmedSessions || []}
            emptyMessage="You have no confirmed scheduled sessions."
          />
          <EntrySection
            title="Waiting list"
            entries={data?.waitingListEntries || []}
            emptyMessage="You have no waiting-list entries."
          />
          <EntrySection
            title="Unscheduled commitments"
            entries={data?.unscheduledCommitments || []}
            unscheduled
            emptyMessage="You have no confirmed events awaiting allocation."
          />
        </div>
      )}
    </section>
  )
}

export default MyTimetablePage

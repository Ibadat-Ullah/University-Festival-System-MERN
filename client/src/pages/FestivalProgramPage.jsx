import { useEffect, useState } from 'react'
import { CalendarDays, MapPin, RefreshCw, Ticket } from 'lucide-react'
import { Link } from 'react-router-dom'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import PageHeader from '../components/PageHeader.jsx'
import { formatKarachiDate } from '../utils/karachiTime.js'
import { fetchPublicProgram } from '../services/program.js'

function formatDay(day) {
  return new Intl.DateTimeFormat('en-PK', {
    timeZone: 'Asia/Karachi',
    dateStyle: 'full',
  }).format(new Date(`${day}T12:00:00+05:00`))
}

function ProgramEventCard({ event }) {
  const scheduled = event.programState === 'scheduled'
  return (
    <Card className="flex h-full flex-col p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-teal-700">
            {event.eventCode} · {event.format}
          </p>
          <h3 className="mt-2 text-lg font-bold text-navy-950">{event.title}</h3>
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold ${
            scheduled
              ? 'bg-teal-50 text-teal-800'
              : 'bg-amber-50 text-amber-800'
          }`}
        >
          {scheduled ? event.state : 'Unscheduled'}
        </span>
      </div>
      <p className="mt-3 line-clamp-3 flex-1 text-sm leading-6 text-slate-600">
        {event.description}
      </p>
      <dl className="mt-5 space-y-3 border-t border-slate-100 pt-4 text-sm">
        {scheduled ? (
          <>
            <div className="flex items-start gap-2 text-slate-600">
              <CalendarDays className="mt-0.5 shrink-0 text-teal-700" size={16} aria-hidden="true" />
              <div>
                <dt className="sr-only">Festival session</dt>
                <dd>{formatDay(event.programDay)}</dd>
                <dd className="mt-1">
                  {formatKarachiDate(event.sessionStartsAt)} – {formatKarachiDate(event.sessionEndsAt)}
                </dd>
              </div>
            </div>
            <div className="flex items-center gap-2 text-slate-600">
              <MapPin className="shrink-0 text-teal-700" size={16} aria-hidden="true" />
              <dt className="sr-only">Venue</dt>
              <dd>{event.venueRef.code} · {event.venueRef.name}</dd>
            </div>
          </>
        ) : (
          <div className="flex items-center gap-2 text-amber-800">
            <CalendarDays className="shrink-0" size={16} aria-hidden="true" />
            <dt className="sr-only">Festival session</dt>
            <dd>Awaiting venue and session allocation</dd>
          </div>
        )}
        <div className="flex items-center justify-between gap-3 text-slate-600">
          <span className="flex items-center gap-2">
            <Ticket className="text-teal-700" size={16} aria-hidden="true" />
            {event.registrationStatus === 'open'
              ? 'Registration open'
              : event.registrationStatus === 'upcoming'
                ? 'Registration upcoming'
                : 'Registration closed'}
          </span>
          <span className="font-semibold text-navy-950">
            {event.remainingPlaces} places left
          </span>
        </div>
      </dl>
      <Link
        className="mt-5 inline-flex w-fit text-sm font-semibold text-teal-700 hover:text-teal-800"
        to={`/events/${event._id}`}
      >
        Event details and registration
      </Link>
    </Card>
  )
}

function CancellationNotice({ event }) {
  return (
    <Card className="p-5">
      <p className="text-xs font-bold uppercase tracking-wider text-rose-700">
        {event.eventCode} · Event cancelled
      </p>
      <h3 className="mt-2 text-lg font-bold text-navy-950">{event.title}</h3>
      <p className="mt-3 text-sm leading-6 text-slate-700">
        {event.cancellationRecord.reason}
      </p>
      <p className="mt-3 text-xs text-slate-500">
        Recorded {formatKarachiDate(event.cancellationRecord.festivalAt)} Pakistan time.
      </p>
      <Link
        className="mt-4 inline-flex text-sm font-semibold text-teal-700 hover:text-teal-800"
        to={`/events/${event._id}`}
      >
        Cancellation record
      </Link>
    </Card>
  )
}

function FestivalProgramPage() {
  const [data, setData] = useState(null)
  const [programDay, setProgramDay] = useState('')
  const [venueId, setVenueId] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    fetchPublicProgram({
      ...(programDay ? { programDay } : {}),
      ...(venueId ? { venueId } : {}),
    })
      .then((result) => {
        if (active) {
          setData(result)
          setError('')
        }
      })
      .catch((requestError) => {
        if (active) {
          setData(null)
          setError(
            requestError.response?.data?.error?.message ||
              'Unable to load the festival program.',
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [programDay, refreshKey, venueId])

  const scheduledEvents = data?.scheduledEvents || []
  const unscheduledEvents = data?.unscheduledEvents || []
  const cancelledEvents = data?.cancelledEvents || []

  return (
    <section>
      <PageHeader
        eyebrow={data?.festival?.name || 'Festival'}
        title="Festival program"
        description="Browse scheduled sessions by festival day and venue. Published events awaiting allocation remain listed as unscheduled and open for registration when the festival clock allows."
        actions={
          <Button
            disabled={loading}
            onClick={() => {
              setLoading(true)
              setRefreshKey((current) => current + 1)
            }}
            variant="secondary"
          >
            <RefreshCw size={16} aria-hidden="true" />
            {loading ? 'Refreshing…' : 'Refresh program'}
          </Button>
        }
      />

      <Card className="mb-6 p-4 sm:p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-medium text-slate-700">
            Festival day
            <select
              className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-navy-950"
              onChange={(event) => {
                setLoading(true)
                setProgramDay(event.target.value)
              }}
              value={programDay}
            >
              <option value="">All festival days</option>
              {(data?.days || []).map((day) => (
                <option key={day} value={day}>{formatDay(day)}</option>
              ))}
            </select>
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Venue
            <select
              className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-navy-950"
              onChange={(event) => {
                setLoading(true)
                setVenueId(event.target.value)
              }}
              value={venueId}
            >
              <option value="">All venues</option>
              {(data?.venues || []).map((venue) => (
                <option key={venue._id} value={venue._id}>
                  {venue.code} · {venue.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          Unscheduled events remain visible regardless of the selected day or venue.
        </p>
      </Card>

      {error && (
        <p className="mb-5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">
          {error}
        </p>
      )}
      {loading ? (
        <p className="py-12 text-center text-sm text-slate-500">Loading festival program…</p>
      ) : (
        <div className="space-y-8">
          <section aria-labelledby="scheduled-program-heading">
            <h2 className="mb-4 text-xl font-bold text-navy-950" id="scheduled-program-heading">
              Scheduled sessions
            </h2>
            {scheduledEvents.length ? (
              <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
                {scheduledEvents.map((event) => (
                  <ProgramEventCard event={event} key={event._id} />
                ))}
              </div>
            ) : (
              <Card className="p-6 text-sm text-slate-600">
                No scheduled sessions match these filters.
              </Card>
            )}
          </section>
          <section aria-labelledby="unscheduled-program-heading">
            <h2 className="mb-4 text-xl font-bold text-navy-950" id="unscheduled-program-heading">
              Unscheduled events
            </h2>
            {unscheduledEvents.length ? (
              <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
                {unscheduledEvents.map((event) => (
                  <ProgramEventCard event={event} key={event._id} />
                ))}
              </div>
            ) : (
              <Card className="p-6 text-sm text-slate-600">
                There are no published unscheduled events.
              </Card>
            )}
          </section>
          {cancelledEvents.length > 0 && (
            <section aria-labelledby="cancelled-program-heading">
              <h2 className="mb-4 text-xl font-bold text-navy-950" id="cancelled-program-heading">
                Cancellation notices
              </h2>
              <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
                {cancelledEvents.map((event) => (
                  <CancellationNotice event={event} key={event._id} />
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </section>
  )
}

export default FestivalProgramPage

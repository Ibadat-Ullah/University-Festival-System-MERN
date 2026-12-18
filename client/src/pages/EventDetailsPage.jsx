import { useEffect, useState } from 'react'
import { ArrowLeft, CalendarDays, MapPin, Users } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import Card from '../components/Card.jsx'
import PageHeader from '../components/PageHeader.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import { fetchEvent } from '../services/events.js'
import { formatKarachiDate } from '../utils/karachiTime.js'

function EventDetailsPage() {
  const { eventId } = useParams()
  const [event, setEvent] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    fetchEvent(eventId)
      .then((result) => {
        if (active) setEvent(result)
      })
      .catch((requestError) => {
        if (active) {
          setError(
            requestError.response?.data?.error?.message ||
              'Unable to load this event.',
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [eventId])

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
        actions={<StatusBadge state={event.state} />}
      />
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
              <dd className="mt-2 font-semibold text-navy-950">{event.venue}</dd>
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
    </section>
  )
}

export default EventDetailsPage

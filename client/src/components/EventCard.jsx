import { useEffect, useState } from 'react'
import { CalendarDays, MapPin, Ticket } from 'lucide-react'
import Card from './Card.jsx'
import StatusBadge from './StatusBadge.jsx'
import { formatKarachiDate } from '../utils/karachiTime.js'
import { fetchRegistrationSummary } from '../services/task2.js'

function EventCard({ event }) {
  const [registration, setRegistration] = useState(null)
  const [registrationError, setRegistrationError] = useState('')

  useEffect(() => {
    let active = true
    if (event.status !== 'published') return () => { active = false }
    fetchRegistrationSummary(event._id)
      .then((result) => {
        if (active) setRegistration(result)
      })
      .catch((requestError) => {
        if (active) {
          setRegistrationError(
            requestError.response?.data?.error?.message ||
              'Enrollment information is unavailable.',
          )
        }
      })
    return () => {
      active = false
    }
  }, [event._id, event.status])

  return (
    <Card className="flex h-full flex-col p-5 transition hover:-translate-y-0.5 hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-teal-700">
            {event.eventCode}
          </p>
          <h2 className="mt-2 text-lg font-bold text-navy-950">{event.title}</h2>
        </div>
        <StatusBadge state={event.status === 'cancelled' ? 'Cancelled' : event.state} />
      </div>
      <p className="mt-3 line-clamp-3 flex-1 text-sm leading-6 text-slate-600">
        {event.description}
      </p>
      <div className="mt-5 space-y-2 border-t border-slate-100 pt-4 text-sm text-slate-600">
        {event.status === 'cancelled' ? (
          <div className="rounded-lg bg-rose-50 px-3 py-2 text-rose-900">
            <p className="font-semibold">
              {event.cancellationRecord?.festivalAt
                ? `Cancelled ${formatKarachiDate(event.cancellationRecord.festivalAt)}`
                : 'Event cancelled'}
            </p>
            {event.cancellationRecord?.reason && (
              <p className="mt-1 leading-5">{event.cancellationRecord.reason}</p>
            )}
          </div>
        ) : (
          <>
            <p className="flex items-center gap-2">
              <CalendarDays size={16} className="text-teal-700" aria-hidden="true" />
              Registration closes {formatKarachiDate(event.endsAt)}
            </p>
            <p className="flex items-center gap-2">
              <MapPin size={16} className="text-teal-700" aria-hidden="true" />
              {event.venue}
            </p>
          </>
        )}
        <p className="flex items-center gap-2">
          <Ticket size={16} className="text-teal-700" aria-hidden="true" />
          {event.format} · PKR {event.feePkr.toLocaleString('en-PK')}
        </p>
      </div>
      <div className="mt-4 flex items-center justify-between text-xs text-slate-500">
        <span>Capacity {event.capacity}</span>
        <span>{event.createdBy?.name || 'Festival organizer'}</span>
      </div>
      {event.status === 'published' && (
        <div className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
          {registration ? (
            <div className="flex flex-wrap justify-between gap-x-3 gap-y-1">
              <span>
                {registration.registrationStatus === 'open'
                  ? 'Registration open'
                  : registration.registrationStatus === 'upcoming'
                    ? 'Registration opens later'
                    : 'Registration closed'}
              </span>
              <span>{registration.occupancy} occupied · {registration.vacancies} vacancies · {registration.queueSize} waiting</span>
            </div>
          ) : registrationError ? (
            <span className="text-rose-700" role="status">{registrationError}</span>
          ) : (
            <span>Loading availability…</span>
          )}
        </div>
      )}
    </Card>
  )
}

export default EventCard

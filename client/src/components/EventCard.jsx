import { CalendarDays, MapPin, Ticket } from 'lucide-react'
import Card from './Card.jsx'
import StatusBadge from './StatusBadge.jsx'
import { formatKarachiDate } from '../utils/karachiTime.js'

function EventCard({ event }) {
  return (
    <Card className="flex h-full flex-col p-5 transition hover:-translate-y-0.5 hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-teal-700">
            {event.eventCode}
          </p>
          <h2 className="mt-2 text-lg font-bold text-navy-950">{event.title}</h2>
        </div>
        <StatusBadge state={event.state} />
      </div>
      <p className="mt-3 line-clamp-3 flex-1 text-sm leading-6 text-slate-600">
        {event.description}
      </p>
      <div className="mt-5 space-y-2 border-t border-slate-100 pt-4 text-sm text-slate-600">
        <p className="flex items-center gap-2">
          <CalendarDays size={16} className="text-teal-700" aria-hidden="true" />
          Registration closes {formatKarachiDate(event.endsAt)}
        </p>
        <p className="flex items-center gap-2">
          <MapPin size={16} className="text-teal-700" aria-hidden="true" />
          {event.venue}
        </p>
        <p className="flex items-center gap-2">
          <Ticket size={16} className="text-teal-700" aria-hidden="true" />
          {event.format} · PKR {event.feePkr.toLocaleString('en-PK')}
        </p>
      </div>
      <div className="mt-4 flex items-center justify-between text-xs text-slate-500">
        <span>Capacity {event.capacity}</span>
        <span>{event.createdBy?.name || 'Festival organizer'}</span>
      </div>
    </Card>
  )
}

export default EventCard

import { useEffect, useState } from 'react'
import { ArrowRight, CalendarCheck, UserRound } from 'lucide-react'
import { Link } from 'react-router-dom'
import Card from '../components/Card.jsx'
import EventCard from '../components/EventCard.jsx'
import FestivalOverview from '../components/FestivalOverview.jsx'
import PageHeader from '../components/PageHeader.jsx'
import useAuth from '../contexts/useAuth.js'
import { fetchEvents } from '../services/events.js'

function ParticipantDashboardPage() {
  const { user } = useAuth()
  const [events, setEvents] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    fetchEvents({ state: 'Open', sort: 'default', limit: 6 })
      .then(({ events: results }) => {
        if (active) setEvents(results)
      })
      .catch((requestError) => {
        if (active) {
          setError(
            requestError.response?.data?.error?.message ||
              'Unable to load currently open events.',
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  return (
    <section>
      <PageHeader
        eyebrow="Participant dashboard"
        title={`Welcome, ${user?.name || 'participant'}`}
        description="Your festival information and currently open events."
        actions={
          <Link
            className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-700"
            to="/events"
          >
            Browse programme <ArrowRight size={16} aria-hidden="true" />
          </Link>
        }
      />
      <FestivalOverview user={user} />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(17rem,0.7fr)]">
        <div>
          <div className="mb-4 flex items-end justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.16em] text-teal-700">
                Live now
              </p>
              <h2 className="mt-1 text-xl font-bold text-navy-950">
                Open events
              </h2>
            </div>
            <span className="text-xs text-slate-500">Up to 6 events</span>
          </div>
          {error && (
            <p
              className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
              role="alert"
            >
              {error}
            </p>
          )}
          {loading ? (
            <p className="py-10 text-sm text-slate-500">Loading open events…</p>
          ) : events.length ? (
            <div className="grid gap-4 sm:grid-cols-2">
              {events.map((event) => (
                <Link
                  className="block h-full rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
                  key={event._id}
                  to={`/events/${event._id}`}
                >
                  <EventCard event={event} />
                </Link>
              ))}
            </div>
          ) : (
            <Card className="p-6">
              <CalendarCheck className="text-teal-700" size={22} aria-hidden="true" />
              <h3 className="mt-3 font-bold text-navy-950">Nothing open right now</h3>
              <p className="mt-1 text-sm leading-6 text-slate-600">
                Check the upcoming programme to plan your next event.
              </p>
            </Card>
          )}
        </div>

        <Card className="h-fit p-6">
          <div className="flex items-center justify-between gap-3">
            <span className="flex size-11 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
              <UserRound size={21} aria-hidden="true" />
            </span>
            <Link
              className="text-sm font-semibold text-teal-700 hover:text-teal-800"
              to="/profile"
            >
              Edit profile
            </Link>
          </div>
          <h2 className="mt-5 text-lg font-bold text-navy-950">My information</h2>
          <dl className="mt-4 space-y-4 text-sm">
            <div>
              <dt className="text-xs font-medium text-slate-500">Name</dt>
              <dd className="mt-1 font-semibold text-navy-950">{user?.name}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Email</dt>
              <dd className="mt-1 break-all font-semibold text-navy-950">{user?.email}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">University</dt>
              <dd className="mt-1 font-semibold text-navy-950">
                {user?.university || 'Not added'}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Academic division</dt>
              <dd className="mt-1 font-semibold text-navy-950">
                {user?.academicDivision || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Profile ID</dt>
              <dd className="mt-1 break-all font-mono text-xs font-semibold text-navy-950">
                {user?._id || user?.id}
              </dd>
            </div>
          </dl>
          <Link
            className="mt-5 inline-flex w-full items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-navy-900 transition hover:bg-slate-50"
            to="/profile"
          >
            Manage my profile
          </Link>
        </Card>
      </div>
    </section>
  )
}

export default ParticipantDashboardPage

import { useEffect, useState } from 'react'
import {
  ArrowRight,
  CalendarDays,
  CircleCheck,
  Clock3,
  Shield,
  UserRound,
  Users,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import Card from '../components/Card.jsx'
import PageHeader from '../components/PageHeader.jsx'
import StatCard from '../components/StatCard.jsx'
import FestivalClock from '../components/FestivalClock.jsx'
import api from '../services/api.js'

function AdminDashboardPage() {
  const [accounts, setAccounts] = useState(null)
  const [events, setEvents] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    Promise.all([api.get('/users/stats'), api.get('/events/stats')])
      .then(([accountsResponse, eventsResponse]) => {
        if (active) {
          setAccounts(accountsResponse.data.stats)
          setEvents(eventsResponse.data.stats)
        }
      })
      .catch((requestError) => {
        if (active) {
          setError(
            requestError.response?.data?.error?.message ||
              'Unable to load administration statistics.',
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
        eyebrow="Administrator dashboard"
        title="Festival overview"
        description="Monitor account access and the complete event programme."
        actions={
          <Link
            className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-700"
            to="/settings"
          >
            Festival settings <ArrowRight size={16} aria-hidden="true" />
          </Link>
        }
      />
      <FestivalClock />
      {error && (
        <p
          className="mb-5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          role="alert"
        >
          {error}
        </p>
      )}
      {loading ? (
        <p className="py-10 text-sm text-slate-500">
          Loading festival statistics…
        </p>
      ) : (
        <>
          <section aria-labelledby="accounts-heading">
            <div className="mb-3 flex items-end justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-teal-700">
                  Access and accounts
                </p>
                <h2 className="mt-1 text-xl font-bold text-navy-950" id="accounts-heading">
                  User statistics
                </h2>
              </div>
              <Link
                className="inline-flex items-center gap-1 text-sm font-semibold text-teal-700"
                to="/users"
              >
                Manage users <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
              <StatCard icon={Users} label="Total accounts" value={accounts?.total ?? 0} />
              <StatCard icon={UserRound} label="Participants" value={accounts?.participant ?? 0} />
              <StatCard icon={CalendarDays} label="Organizers" value={accounts?.organizer ?? 0} />
              <StatCard icon={CircleCheck} label="Judges" value={accounts?.judge ?? 0} />
              <StatCard icon={Shield} label="Administrators" value={accounts?.admin ?? 0} />
            </div>
          </section>
          <section aria-labelledby="events-heading" className="mt-8">
            <div className="mb-3 flex items-end justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.16em] text-teal-700">
                  Festival programme
                </p>
                <h2 className="mt-1 text-xl font-bold text-navy-950" id="events-heading">
                  Event statistics
                </h2>
              </div>
              <Link
                className="inline-flex items-center gap-1 text-sm font-semibold text-teal-700"
                to="/events"
              >
                View events <ArrowRight size={15} aria-hidden="true" />
              </Link>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
              <StatCard icon={CalendarDays} label="Total events" value={events?.total ?? 0} />
              <StatCard icon={Clock3} label="Draft" value={events?.draft ?? 0} />
              <StatCard icon={CalendarDays} label="Upcoming" value={events?.upcoming ?? 0} />
              <StatCard icon={CircleCheck} label="Open" value={events?.open ?? 0} />
              <StatCard icon={CircleCheck} label="Closed" value={events?.closed ?? 0} />
            </div>
          </section>
        </>
      )}
      <Card className="mt-8 flex flex-wrap items-center justify-between gap-4 bg-navy-950 p-5 text-white">
        <div>
          <h2 className="font-bold">Administrator controls</h2>
          <p className="mt-1 text-sm text-slate-300">
            Configure the festival clock or grant organizer and judge access.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            className="rounded-lg border border-white/20 px-3 py-2 text-sm font-semibold hover:bg-white/10"
            to="/users"
          >
            Manage accounts
          </Link>
          <Link
            className="rounded-lg bg-teal-500 px-3 py-2 text-sm font-semibold text-navy-950 hover:bg-teal-400"
            to="/settings"
          >
            Configure festival
          </Link>
        </div>
      </Card>
    </section>
  )
}

export default AdminDashboardPage

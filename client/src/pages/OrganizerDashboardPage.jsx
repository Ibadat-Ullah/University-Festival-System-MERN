import { useEffect, useState } from 'react'
import { ArrowRight, CalendarClock, CheckCircle2, CircleDashed, Clock3 } from 'lucide-react'
import { Link } from 'react-router-dom'
import PageHeader from '../components/PageHeader.jsx'
import StatCard from '../components/StatCard.jsx'
import FestivalClock from '../components/FestivalClock.jsx'
import api from '../services/api.js'

const stateCards = [
  { key: 'draft', label: 'Drafts', icon: CircleDashed },
  { key: 'upcoming', label: 'Upcoming', icon: CalendarClock },
  { key: 'open', label: 'Open now', icon: Clock3 },
  { key: 'closed', label: 'Closed', icon: CheckCircle2 },
]

function OrganizerDashboardPage() {
  const [stats, setStats] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    api
      .get('/events/stats')
      .then(({ data }) => {
        if (active) setStats(data.stats)
      })
      .catch((requestError) => {
        if (active) {
          setError(
            requestError.response?.data?.error?.message ||
              'Unable to load your event statistics.',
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
        eyebrow="Organizer dashboard"
        title="Your event programme"
        description="Track event progress and manage your schedule. Counts include only events you own."
        actions={
          <Link
            className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-700"
            to="/manage/events"
          >
            Manage events <ArrowRight size={16} aria-hidden="true" />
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
        <p className="py-10 text-sm text-slate-500">Loading your statistics…</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {stateCards.map(({ key, label, icon }) => (
            <StatCard
              icon={icon}
              key={key}
              label={label}
              value={stats?.[key] ?? 0}
            />
          ))}
        </div>
      )}
      <div className="mt-7 rounded-2xl border border-teal-100 bg-teal-50 p-5 sm:flex sm:items-center sm:justify-between sm:gap-6">
        <div>
          <h2 className="font-bold text-navy-950">Ready to add an event?</h2>
          <p className="mt-1 text-sm leading-6 text-slate-600">
            Save a draft first, then publish when its schedule is ready.
          </p>
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5">
          <div>
            <h2 className="font-bold text-navy-950">Enrollment and waiting lists</h2>
            <p className="mt-1 text-sm text-slate-600">Inspect capacity, ordered claims, rosters, and allowance blockers for your events.</p>
          </div>
          <Link className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-navy-900 hover:bg-slate-50" to="/manage/enrollment">
            Review enrollment
          </Link>
        </div>
        <Link
          className="mt-4 inline-flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 sm:mt-0"
          to="/manage/events?create=1"
        >
          Create event <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </div>
    </section>
  )
}

export default OrganizerDashboardPage

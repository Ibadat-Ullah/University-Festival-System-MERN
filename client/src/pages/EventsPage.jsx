import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { Link } from 'react-router-dom'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import EventCard from '../components/EventCard.jsx'
import PageHeader from '../components/PageHeader.jsx'
import { fetchEvents } from '../services/events.js'
import useAuth from '../contexts/useAuth.js'

const pageSize = 6

function EventsPage() {
  const { user } = useAuth()
  const [events, setEvents] = useState([])
  const [pagination, setPagination] = useState({ page: 1, pages: 0, total: 0 })
  const [search, setSearch] = useState('')
  const [format, setFormat] = useState('')
  const [state, setState] = useState('')
  const [sort, setSort] = useState('default')
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    const timer = setTimeout(() => {
      fetchEvents({
        page,
        limit: pageSize,
        search: search.trim() || undefined,
        format: format || undefined,
        state: state || undefined,
        sort,
      })
        .then((result) => {
          if (active) {
            setEvents(result.events)
            setPagination(result.pagination)
            setError('')
          }
        })
        .catch((requestError) => {
          if (active) {
            setError(
              requestError.response?.data?.error?.message ||
                'Unable to load festival events.',
            )
          }
        })
        .finally(() => {
          if (active) setLoading(false)
        })
    }, search ? 250 : 0)

    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [format, page, search, sort, state])

  function updateFilter(setter, value) {
    setLoading(true)
    setter(value)
    setPage(1)
  }

  const canManageEvents = user?.role === 'organizer'
  const firstResult = pagination.total
    ? (pagination.page - 1) * pageSize + 1
    : 0
  const lastResult = Math.min(pagination.page * pageSize, pagination.total)

  return (
    <section>
      <PageHeader
        eyebrow="Festival programme"
        title="Explore events"
        description="Search workshops and competitions, refine the programme, and open an event for its full details."
        actions={
          canManageEvents && (
            <Link
              className="inline-flex items-center rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-700"
              to="/manage/events"
            >
              Manage events
            </Link>
          )
        }
      />

      <Card className="mb-6 p-4 sm:p-5">
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-[minmax(14rem,1.5fr)_repeat(3,minmax(9rem,1fr))]">
          <label className="relative block text-sm font-medium text-slate-700">
            Search events
            <Search
              className="absolute left-3 top-10 text-slate-400"
              size={17}
              aria-hidden="true"
            />
            <input
              className="mt-2 w-full rounded-lg border border-slate-300 py-2.5 pl-9 pr-3 text-sm text-navy-950 outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
              onChange={(event) => updateFilter(setSearch, event.target.value)}
              placeholder={
                user?.role === 'organizer' || user?.role === 'admin'
                  ? 'Search title or event code'
                  : 'Search by title'
              }
              type="search"
              value={search}
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Format
            <select
              className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-navy-950 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
              onChange={(event) => updateFilter(setFormat, event.target.value)}
              value={format}
            >
              <option value="">All formats</option>
              <option value="Workshop">Workshop</option>
              <option value="Competition">Competition</option>
            </select>
          </label>
          <label className="block text-sm font-medium text-slate-700">
            State
            <select
              className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-navy-950 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
              onChange={(event) => updateFilter(setState, event.target.value)}
              value={state}
            >
              <option value="">All states</option>
              {user?.role === 'admin' && <option value="Draft">Draft</option>}
              <option value="Upcoming">Upcoming</option>
              <option value="Open">Open</option>
              <option value="Closed">Closed</option>
            </select>
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Sort by
            <select
              className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-navy-950 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
              onChange={(event) => updateFilter(setSort, event.target.value)}
              value={sort}
            >
              <option value="default">State, then closing time</option>
              <option value="closingAsc">Closing time: soonest</option>
              <option value="closingDesc">Closing time: latest</option>
              <option value="feeAsc">Fee: low to high</option>
              <option value="feeDesc">Fee: high to low</option>
            </select>
          </label>
        </div>
        <div className="mt-4 flex justify-end">
          <Button
            disabled={!search && !format && !state && sort === 'default'}
            onClick={() => {
              setLoading(true)
              setSearch('')
              setFormat('')
              setState('')
              setSort('default')
              setPage(1)
            }}
            variant="secondary"
          >
            Clear Filters
          </Button>
        </div>
      </Card>

      <div className="mb-4 flex min-h-6 items-center justify-between gap-3">
        <p className="text-sm text-slate-600" aria-live="polite">
          {loading
            ? 'Finding events…'
            : pagination.total === 0
              ? '0 events found'
              : `Showing ${firstResult}–${lastResult} of ${pagination.total} events`}
        </p>
        <p className="text-xs text-slate-500">Times shown in Asia/Karachi</p>
      </div>

      {error && (
        <p
          className="mb-5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          role="alert"
        >
          {error}
        </p>
      )}
      {loading ? (
        <p className="py-12 text-center text-sm text-slate-500">
          Loading events…
        </p>
      ) : events.length > 0 ? (
        <>
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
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
          <nav
            aria-label="Event result pages"
            className="mt-7 flex flex-wrap items-center justify-between gap-3"
          >
            <p className="text-sm text-slate-500">
              Page {pagination.page} of {pagination.pages}
            </p>
            <div className="flex gap-2">
              <Button
                disabled={page <= 1}
                onClick={() => {
                  setLoading(true)
                  setPage((current) => current - 1)
                }}
                variant="secondary"
              >
                <ChevronLeft size={16} aria-hidden="true" /> Previous
              </Button>
              <Button
                disabled={page >= pagination.pages}
                onClick={() => {
                  setLoading(true)
                  setPage((current) => current + 1)
                }}
                variant="secondary"
              >
                Next <ChevronRight size={16} aria-hidden="true" />
              </Button>
            </div>
          </nav>
        </>
      ) : (
        <Card className="px-6 py-14 text-center">
          <h2 className="text-lg font-bold text-navy-950">
            {error ? 'Events could not be loaded' : 'No matching events'}
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-600">
            {error
              ? 'Please try again in a moment.'
              : 'Try a different search or clear one of the selected filters.'}
          </p>
        </Card>
      )}
    </section>
  )
}

export default EventsPage

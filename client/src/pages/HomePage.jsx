import { useEffect, useState } from 'react'
import { ArrowRight, CalendarDays, Clock3, MapPin } from 'lucide-react'
import { Link } from 'react-router-dom'
import Card from '../components/Card.jsx'
import EventCard from '../components/EventCard.jsx'
import PageHeader from '../components/PageHeader.jsx'
import api from '../services/api.js'
import useAuth from '../contexts/useAuth.js'

function formatFestivalDate(value) {
  if (!value) return null
  const date = new Date(`${value}T00:00:00+05:00`)
  return new Intl.DateTimeFormat('en-PK', {
    timeZone: 'Asia/Karachi',
    dateStyle: 'medium',
  }).format(date)
}

function HomePage() {
  const { user } = useAuth()
  const [settings, setSettings] = useState(null)
  const [eventSummary, setEventSummary] = useState(null)
  const [settingsError, setSettingsError] = useState('')
  const [eventsError, setEventsError] = useState('')
  const [loadingEvents, setLoadingEvents] = useState(true)

  useEffect(() => {
    let active = true
    api
      .get('/settings')
      .then(({ data }) => {
        if (active) setSettings(data.settings)
      })
      .catch((error) => {
        if (active) {
          setSettingsError(
            error.response?.data?.error?.message ||
              'Festival information is temporarily unavailable.',
          )
        }
      })

    api
      .get('/events/summary')
      .then(({ data }) => {
        if (active) setEventSummary(data)
      })
      .catch((error) => {
        if (active) {
          setEventsError(
            error.response?.data?.error?.message ||
            'Registration deadlines are temporarily unavailable.',
          )
        }
      })
      .finally(() => {
        if (active) setLoadingEvents(false)
      })

    return () => {
      active = false
    }
  }, [])

  const startDate = formatFestivalDate(settings?.festivalStartDate)
  const endDate = formatFestivalDate(settings?.festivalEndDate)
  const storedClock = settings?.festivalClock
    ? new Intl.DateTimeFormat('en-PK', {
        timeZone: 'Asia/Karachi',
        dateStyle: 'medium',
        timeStyle: 'short',
        hour12: false,
      }).format(new Date(settings.festivalClock))
    : 'Not configured'

  return (
    <div className="space-y-12">
      <section className="overflow-hidden rounded-3xl bg-navy-950 px-6 py-10 text-white shadow-lg sm:px-10 sm:py-14">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-teal-300">
          Three days of ideas, creativity, and competition
        </p>
        <div className="mt-4 grid items-end gap-8 lg:grid-cols-[1fr_auto]">
          <div>
            <h1 className="max-w-3xl text-4xl font-bold tracking-tight sm:text-5xl">
              {settings?.festivalName || 'Festival Platform'}
            </h1>
            <p className="mt-4 max-w-2xl text-base leading-7 text-slate-300">
              {settings?.description ||
                'Find your next workshop, meet fellow creators, and explore the festival programme.'}
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Link
                className="inline-flex items-center gap-2 rounded-lg bg-teal-500 px-4 py-2.5 text-sm font-semibold text-navy-950 transition hover:bg-teal-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300 focus-visible:ring-offset-2 focus-visible:ring-offset-navy-950"
                to="/events"
              >
                Explore events <ArrowRight size={17} aria-hidden="true" />
              </Link>
              <Link
                className="rounded-lg border border-white/25 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-white/10"
                to="/register"
              >
                Join the festival
              </Link>
            </div>
          </div>
          <div className="min-w-52 rounded-2xl border border-white/10 bg-white/5 p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-teal-300">
              Festival dates
            </p>
            <p className="mt-2 text-lg font-bold">
              {startDate && endDate ? `${startDate} – ${endDate}` : 'Coming soon'}
            </p>
            <p className="mt-1 text-xs text-slate-300">All times Asia/Karachi</p>
          </div>
        </div>
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        <Card className="p-5">
          <p className="text-sm text-slate-500">Published events</p>
          <p className="mt-2 text-3xl font-bold text-navy-950">
            {eventSummary?.totalPublishedEvents ?? '—'}
          </p>
        </Card>
        <Card className="p-5">
          <p className="text-sm text-slate-500">Festival clock · Asia/Karachi</p>
          <p className="mt-2 font-semibold text-navy-950">{storedClock}</p>
        </Card>
        {user && (
          <Card className="p-5">
            <p className="text-sm text-slate-500">Profile ID</p>
            <p className="mt-2 break-all font-mono text-sm font-semibold text-navy-950">
              {user._id || user.id}
            </p>
          </Card>
        )}
      </section>

      {settingsError && (
        <p
          className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          role="alert"
        >
          {settingsError}
        </p>
      )}

      <section>
        <PageHeader
          eyebrow="Festival schedule"
          title="Upcoming registration deadlines"
          description="The next events whose registration windows are still open or upcoming."
          actions={
            <Link
              className="inline-flex items-center gap-2 text-sm font-semibold text-teal-700 hover:text-teal-800"
              to="/events"
            >
              Full programme <ArrowRight size={16} aria-hidden="true" />
            </Link>
          }
        />
        {eventsError && (
          <p
            className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
            role="alert"
          >
            {eventsError}
          </p>
        )}
        {loadingEvents ? (
          <p className="py-10 text-center text-sm text-slate-500">
            Loading upcoming events…
          </p>
        ) : eventSummary?.deadlines?.length ? (
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            {eventSummary.deadlines.map((event) => (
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
          <Card className="grid gap-6 p-6 sm:grid-cols-3 sm:items-center">
            <div className="flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                <CalendarDays size={19} aria-hidden="true" />
              </span>
              <div>
                <p className="text-xs text-slate-500">Dates</p>
                <p className="text-sm font-semibold text-navy-950">
                  {startDate && endDate ? `${startDate} – ${endDate}` : 'To be announced'}
                </p>
              </div>
            </div>
            <p className="text-sm leading-6 text-slate-600 sm:col-span-2">
              Event registration deadlines will appear here as the programme is
              published.
            </p>
          </Card>
        )}
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        {[
          {
            icon: Clock3,
            title: 'Plan your day',
            detail: 'Browse event times and build a festival schedule.',
          },
          {
            icon: MapPin,
            title: 'Find your venue',
            detail: 'Each event listing includes its location and capacity.',
          },
          {
            icon: CalendarDays,
            title: 'Stay in the loop',
            detail: 'Check back for new workshops and competitions.',
          },
        ].map(({ icon: Icon, title, detail }) => (
          <Card className="p-5" key={title}>
            <Icon className="text-teal-700" size={21} aria-hidden="true" />
            <h2 className="mt-4 font-bold text-navy-950">{title}</h2>
            <p className="mt-1 text-sm leading-6 text-slate-600">{detail}</p>
          </Card>
        ))}
      </section>
    </div>
  )
}

export default HomePage

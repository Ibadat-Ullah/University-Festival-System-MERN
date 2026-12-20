import { useEffect, useState } from 'react'
import { ArrowLeft, Award, ExternalLink } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import PageHeader from '../components/PageHeader.jsx'
import { fetchEvent } from '../services/events.js'
import {
  fetchCompetitionResults,
  publishCompetitionResults,
} from '../services/results.js'

function getErrorMessage(error) {
  return (
    error.response?.data?.error?.message ||
    error.message ||
    'Unable to manage competition results.'
  )
}

function OrganizerResultsPage() {
  const { eventId } = useParams()
  const [event, setEvent] = useState(null)
  const [publication, setPublication] = useState(null)
  const [loadedEventId, setLoadedEventId] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let active = true
    async function loadPage() {
      try {
        const eventRecord = await fetchEvent(eventId)
        if (!active) return
        setEvent(eventRecord)
        try {
          const results = await fetchCompetitionResults(eventId)
          if (active) setPublication(results.publication)
        } catch (requestError) {
          if (requestError.response?.status === 404) {
            if (active) setPublication(null)
          } else {
            throw requestError
          }
        }
        if (active) setError('')
      } catch (requestError) {
        if (active) setError(getErrorMessage(requestError))
      } finally {
        if (active) {
          setLoadedEventId(eventId)
          setLoading(false)
        }
      }
    }
    loadPage()
    return () => {
      active = false
    }
  }, [eventId])

  async function handlePublish() {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await publishCompetitionResults(eventId)
      setPublication(result.publication)
      setNotice('The first results version is now published.')
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setBusy(false)
    }
  }

  const canPublish =
    loadedEventId === eventId &&
    String(event?._id) === eventId &&
    event?.format === 'Competition' &&
    event?.status === 'published' &&
    event?.attendanceState === 'final' &&
    !publication

  return (
    <section>
      <PageHeader
        eyebrow="Organizer workspace"
        title="Competition results"
        description="Publish the first immutable results version after attendance is final and every qualified team has three submitted evaluations."
        actions={
          <Link
            className="inline-flex items-center gap-2 text-sm font-semibold text-teal-700"
            to="/manage/events"
          >
            <ArrowLeft size={16} aria-hidden="true" />
            Manage events
          </Link>
        }
      />

      {error && (
        <p className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">
          {notice}
        </p>
      )}

      {loading || loadedEventId !== eventId ? (
        <Card className="p-8 text-center text-sm text-slate-500">
          Loading competition…
        </Card>
      ) : event && loadedEventId === eventId && String(event._id) === eventId ? (
        <Card className="p-6">
          <p className="text-xs font-bold uppercase tracking-wide text-teal-700">
            {event.eventCode} · {event.format}
          </p>
          <h2 className="mt-1 text-xl font-bold text-navy-950">{event.title}</h2>
          <p className="mt-2 text-sm text-slate-600">
            Attendance: {event.attendanceState?.replaceAll('_', ' ') || 'not opened'}
          </p>
          {publication ? (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
              <div>
                <p className="font-semibold text-emerald-900">
                  Results version {publication.version} published
                </p>
                <p className="mt-1 text-sm text-emerald-800">
                  Published results are immutable. Accepted appeals create a new version.
                </p>
              </div>
              <Link
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800"
                to={`/results?eventId=${eventId}`}
              >
                <ExternalLink size={16} aria-hidden="true" />
                View public results
              </Link>
            </div>
          ) : (
            <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-sm leading-6 text-slate-700">
                Unpublished evaluations remain private to their judges. Publishing requires finalized attendance, at least one qualified team, and a current submission from all three assigned judges for every qualified team.
              </p>
              <Button
                className="mt-4"
                disabled={!canPublish || busy}
                onClick={handlePublish}
              >
                <Award size={17} aria-hidden="true" />
                {busy ? 'Publishing…' : 'Publish first results version'}
              </Button>
              {!canPublish && (
                <p className="mt-3 text-xs text-slate-500">
                  Results can be published here only for a published competition with finalized attendance.
                </p>
              )}
            </div>
          )}
        </Card>
      ) : null}
    </section>
  )
}

export default OrganizerResultsPage

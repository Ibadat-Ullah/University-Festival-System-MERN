import { useEffect, useState } from 'react'
import { CalendarPlus, Check, CircleOff, Pencil, Plus, Trash2 } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import DataTable from '../components/DataTable.jsx'
import EventForm from '../components/EventForm.jsx'
import Modal from '../components/Modal.jsx'
import PageHeader from '../components/PageHeader.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import { formatKarachiDate } from '../utils/karachiTime.js'
import {
  cancelEvent,
  createEvent,
  deleteEvent,
  fetchEvents,
  publishEvent,
  unpublishEvent,
  updateEvent,
} from '../services/events.js'

function ManageEventsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [events, setEvents] = useState([])
  const [search, setSearch] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const [loading, setLoading] = useState(true)
  const [savingAction, setSavingAction] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [formEvent, setFormEvent] = useState(undefined)
  const [confirmAction, setConfirmAction] = useState(null)
  const createFromQuery = searchParams.get('create') === '1'

  useEffect(() => {
    let active = true
    fetchEvents({ limit: 100, search: search || undefined })
      .then(({ events: results }) => {
        if (active) {
          setEvents(results)
          setError('')
        }
      })
      .catch((requestError) => {
        if (active) {
          setError(
            requestError.response?.data?.error?.message ||
              'Unable to load your event records.',
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [refreshKey, search])

  function refreshEvents() {
    setLoading(true)
    setRefreshKey((current) => current + 1)
  }

  function clearCreateQuery() {
    if (!searchParams.has('create')) return
    const nextParams = new URLSearchParams(searchParams)
    nextParams.delete('create')
    setSearchParams(nextParams, { replace: true })
  }

  function closeForm() {
    setFormEvent(undefined)
    clearCreateQuery()
  }

  function openCreateForm() {
    setFormEvent(null)
    clearCreateQuery()
  }

  async function saveEvent(values) {
    setError('')
    setMessage('')
    if (formEvent) {
      await updateEvent(formEvent._id, values)
      setMessage('Event changes saved.')
    } else {
      await createEvent(values)
      setMessage('Draft event created.')
    }
    closeForm()
    refreshEvents()
  }

  async function handlePublication(event) {
    setSavingAction(event._id)
    setError('')
    setMessage('')
    try {
      if (event.status === 'published') {
        await unpublishEvent(event._id)
        setMessage(`${event.title} was unpublished.`)
      } else {
        await publishEvent(event._id)
        setMessage(`${event.title} is now published.`)
      }
      refreshEvents()
    } catch (requestError) {
      setError(
        requestError.response?.data?.error?.message ||
          'Unable to change event publication.',
      )
    } finally {
      setSavingAction('')
    }
  }

  async function handleConfirmAction() {
    if (!confirmAction) return
    setSavingAction(confirmAction.event._id)
    setError('')
    setMessage('')
    try {
      if (confirmAction.type === 'delete') {
        await deleteEvent(confirmAction.event._id)
        setMessage('Event deleted.')
      } else {
        await cancelEvent(confirmAction.event._id)
        setMessage('Event cancelled.')
      }
      setConfirmAction(null)
      refreshEvents()
    } catch (requestError) {
      setError(
        requestError.response?.data?.error?.message ||
          'Unable to complete that event action.',
      )
    } finally {
      setSavingAction('')
    }
  }

  const columns = [
    {
      key: 'title',
      label: 'Event',
      render: (event) => (
        <div className="min-w-48">
          <p className="font-semibold text-navy-950">{event.title}</p>
          <p className="mt-1 text-xs text-slate-500">
            {event.eventCode} · {event.format}
          </p>
        </div>
      ),
    },
    {
      key: 'endsAt',
      label: 'Registration closes',
      render: (event) => (
        <span className="whitespace-nowrap text-slate-600">
          {formatKarachiDate(event.endsAt)}
        </span>
      ),
    },
    {
      key: 'state',
      label: 'State',
      render: (event) => <StatusBadge state={event.state} />,
    },
    {
      key: 'capacity',
      label: 'Capacity / fee',
      render: (event) => (
        <span className="whitespace-nowrap text-slate-600">
          {event.capacity} seats · PKR {event.feePkr.toLocaleString('en-PK')}
        </span>
      ),
    },
    {
      key: 'actions',
      label: 'Actions',
      render: (event) => {
        const opened =
          event.status === 'published' && event.state !== 'Upcoming'
        return (
          <div className="flex min-w-56 flex-wrap items-center gap-1">
          <Button
            aria-label={`Edit ${event.title}`}
            className="px-2.5 py-2"
            onClick={() => setFormEvent(event)}
            title="Edit event"
            variant="ghost"
          >
            <Pencil size={16} aria-hidden="true" />
          </Button>
          {event.status !== 'cancelled' && (
            <Button
              className="px-2.5 py-2"
              disabled={savingAction === event._id || opened}
              onClick={() => handlePublication(event)}
              variant={event.status === 'published' ? 'secondary' : 'primary'}
            >
              {event.status === 'published' ? (
                <>
                  <CircleOff size={15} aria-hidden="true" /> Unpublish
                </>
              ) : (
                <>
                  <Check size={15} aria-hidden="true" /> Publish
                </>
              )}
            </Button>
          )}
          {event.status !== 'cancelled' && (
            <Button
              aria-label={`Cancel ${event.title}`}
              className="px-2.5 py-2"
              disabled={opened}
              onClick={() => setConfirmAction({ event, type: 'cancel' })}
              title="Cancel event"
              variant="ghost"
            >
              <CircleOff size={16} aria-hidden="true" />
            </Button>
          )}
          <Button
            aria-label={`Delete ${event.title}`}
            className="px-2.5 py-2 text-rose-700"
            disabled={opened}
            onClick={() => setConfirmAction({ event, type: 'delete' })}
            title="Delete event"
            variant="ghost"
          >
            <Trash2 size={16} aria-hidden="true" />
          </Button>
          </div>
        )
      },
    },
  ]

  return (
    <section>
      <PageHeader
        eyebrow="Organizer workspace"
        title="Manage events"
        description="Create drafts, update your schedule, and publish event details for festival guests."
        actions={
          <Button                     onClick={openCreateForm}>
            <Plus size={17} aria-hidden="true" />
            Create event
          </Button>
        }
      />

      {error && (
        <p
          className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          role="alert"
        >
          {error}
        </p>
      )}
      {message && (
        <p
          className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
          role="status"
        >
          {message}
        </p>
      )}

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="font-bold text-navy-950">Event records</h2>
            <p className="mt-1 text-xs text-slate-500">
              Event codes are generated automatically and cannot be changed.
            </p>
          </div>
          <label className="sr-only" htmlFor="event-search">
            Search events
          </label>
          <input
            className="w-full max-w-xs rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
            id="event-search"
            onChange={(event) => {
              setLoading(true)
              setSearch(event.target.value)
            }}
            placeholder="Search title or event code"
            type="search"
            value={search}
          />
        </div>
        {loading ? (
          <p className="px-5 py-12 text-center text-sm text-slate-500">
            Loading event records…
          </p>
        ) : (
          <DataTable
            columns={columns}
            emptyMessage="No events yet. Create a draft to get started."
            rows={events}
          />
        )}
      </Card>

      {(formEvent !== undefined || createFromQuery) && (
        <Modal
          onClose={closeForm}
          title={formEvent ? 'Edit event' : 'Create event'}
        >
          <EventForm
            event={formEvent || undefined}
            key={formEvent?._id || 'new-event'}
            onCancel={closeForm}
            onSubmit={saveEvent}
          />
        </Modal>
      )}

      {confirmAction && (
        <Modal
          onClose={() => setConfirmAction(null)}
          size="max-w-md"
          title={confirmAction.type === 'delete' ? 'Delete event?' : 'Cancel event?'}
        >
          <p className="text-sm leading-6 text-slate-600">
            {confirmAction.type === 'delete'
              ? `“${confirmAction.event.title}” will be permanently deleted.`
              : `“${confirmAction.event.title}” will be closed and removed from the public programme.`}
          </p>
          <div className="mt-6 flex justify-end gap-3">
            <Button onClick={() => setConfirmAction(null)} variant="secondary">
              Keep event
            </Button>
            <Button
              disabled={savingAction === confirmAction.event._id}
              onClick={handleConfirmAction}
              variant={confirmAction.type === 'delete' ? 'danger' : 'primary'}
            >
              {confirmAction.type === 'delete' ? (
                <>
                  <Trash2 size={16} aria-hidden="true" /> Delete
                </>
              ) : (
                <>
                  <CalendarPlus size={16} aria-hidden="true" /> Cancel event
                </>
              )}
            </Button>
          </div>
        </Modal>
      )}
    </section>
  )
}

export default ManageEventsPage

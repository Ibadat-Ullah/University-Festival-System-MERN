import { useEffect, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import PageHeader from '../components/PageHeader.jsx'
import { fetchNotifications, markNotificationRead } from '../services/task2.js'

const actionLabels = {
  entry_confirmed: 'Registration confirmed',
  entry_waitlisted: 'Added to waiting list',
  entry_promoted: 'Promoted from waiting list',
  entry_withdrawn: 'Entry withdrawn',
  waitlist_expired: 'Waiting-list entry expired',
  invitation_received: 'Team invitation received',
  invitation_accepted: 'Team invitation accepted',
  invitation_declined: 'Team invitation declined',
  invitation_revoked: 'Team invitation revoked',
  invitation_expired: 'Team invitation expired',
  event_allocated: 'Event session scheduled',
  event_rescheduled: 'Event session updated',
}

function formatDate(value) {
  return new Intl.DateTimeFormat('en-PK', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Karachi',
  }).format(new Date(value))
}

function NotificationsPage() {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState('')
  const [error, setError] = useState('')
  const [page, setPage] = useState(1)

  useEffect(() => {
    let active = true
    fetchNotifications({ limit: 20, page })
      .then((result) => {
        if (active) setData(result)
      })
      .catch((requestError) => {
        if (active) {
          setError(
            requestError.response?.data?.error?.message ||
              'Unable to load your notifications.',
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [page])

  async function markRead(notification) {
    setBusyId(notification._id)
    setError('')
    try {
      await markNotificationRead(notification._id)
      setData(await fetchNotifications({ limit: 20, page }))
    } catch (requestError) {
      setError(
        requestError.response?.data?.error?.message ||
          'Unable to update this notification.',
      )
    } finally {
      setBusyId('')
    }
  }

  return (
    <section>
      <PageHeader
        eyebrow="Participant"
        title="Notifications"
        description="Invitation updates, registration decisions, schedule changes, promotions, withdrawals, and expiry notices."
        actions={
          <span className="rounded-full bg-teal-50 px-3 py-1.5 text-sm font-semibold text-teal-800">
            {data?.unreadCount ?? 0} unread
          </span>
        }
      />
      {error && <p className="mb-5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">{error}</p>}
      {loading ? (
        <p className="py-12 text-center text-sm text-slate-500">Loading notifications…</p>
      ) : data?.notifications?.length ? (
        <>
          <div className="space-y-3">
            {data.notifications.map((notification) => (
              <Card className={`p-5 ${notification.readAt ? '' : 'border-teal-200 bg-teal-50/40'}`} key={notification._id}>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <p className="font-bold text-navy-950">
                      {actionLabels[notification.action] || 'Festival update'}
                      {!notification.readAt && <span className="ml-2 inline-block size-2 rounded-full bg-teal-600" aria-label="Unread" />}
                    </p>
                    <p className="mt-1 text-sm text-slate-700">
                      <Link className="font-semibold text-teal-700 hover:underline" to={`/events/${notification.event}`}>
                        {notification.eventCode}
                      </Link>
                      {notification.teamName ? ` · ${notification.teamName}` : ''}
                      {notification.reason ? ` · ${notification.reason}` : ''}
                    </p>
                    <p className="mt-2 text-xs text-slate-500">{formatDate(notification.createdAt)}</p>
                  </div>
                  {!notification.readAt && (
                    <Button
                      disabled={busyId === notification._id}
                      onClick={() => markRead(notification)}
                      variant="secondary"
                    >
                      {busyId === notification._id ? 'Saving…' : 'Mark as read'}
                    </Button>
                  )}
                </div>
              </Card>
            ))}
          </div>
          <nav aria-label="Notification pages" className="mt-5 flex items-center justify-between gap-3">
            <p className="text-sm text-slate-500">Page {data.pagination.page} of {Math.max(1, data.pagination.pages)}</p>
            <div className="flex gap-2">
              <Button disabled={page <= 1} onClick={() => { setLoading(true); setPage((current) => current - 1) }} variant="secondary">
                <ChevronLeft size={16} aria-hidden="true" /> Previous
              </Button>
              <Button disabled={page >= data.pagination.pages} onClick={() => { setLoading(true); setPage((current) => current + 1) }} variant="secondary">
                Next <ChevronRight size={16} aria-hidden="true" />
              </Button>
            </div>
          </nav>
        </>
      ) : (
        <Card className="p-8 text-center text-sm text-slate-600">You do not have any notifications yet.</Card>
      )}
    </section>
  )
}

export default NotificationsPage

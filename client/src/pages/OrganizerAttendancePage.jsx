import { useEffect, useState } from 'react'
import { ArrowLeft, CalendarCheck, Check, ClipboardCheck, X } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import PageHeader from '../components/PageHeader.jsx'
import { formatKarachiDate } from '../utils/karachiTime.js'
import {
  fetchEventAttendance,
  finalizeEventAttendance,
  openEventAttendance,
  updateEventAttendance,
} from '../services/attendance.js'

function getErrorMessage(error) {
  return (
    error.response?.data?.error?.message ||
    error.message ||
    'Unable to manage event attendance.'
  )
}

function OrganizerAttendancePage() {
  const { eventId } = useParams()
  const [attendance, setAttendance] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    let active = true
    fetchEventAttendance(eventId)
      .then((result) => {
        if (active) {
          setAttendance(result)
          setError('')
        }
      })
      .catch((requestError) => {
        if (active) setError(getErrorMessage(requestError))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [eventId])

  async function refresh() {
    setLoading(true)
    try {
      setAttendance(await fetchEventAttendance(eventId))
      setError('')
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setLoading(false)
    }
  }

  async function handleOpen() {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const result = await openEventAttendance(eventId)
      setMessage(`Attendance opened for ${result.attendanceRecordCount} confirmed entries.`)
      await refresh()
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setBusy(false)
    }
  }

  async function handleDecision(record, participantId, status) {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await updateEventAttendance(eventId, record.entryId, participantId, status)
      setMessage('Attendance decision saved.')
      await refresh()
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setBusy(false)
    }
  }

  async function handleFinalize() {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const result = await finalizeEventAttendance(eventId)
      setMessage(`Attendance finalized across ${result.attendanceRecordCount} entries.`)
      await refresh()
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setBusy(false)
    }
  }

  const summary = attendance?.summary
  const state = attendance?.event.attendanceState

  return (
    <section>
      <PageHeader
        eyebrow="Organizer workspace"
        title="Event attendance"
        description="Record one present or absent decision for every confirmed roster member. Attendance becomes immutable when finalized."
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

      {loading ? (
        <p className="py-12 text-center text-sm text-slate-500">Loading event attendance…</p>
      ) : attendance ? (
        <>
          <Card className="mb-5 p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-teal-700">
                  {attendance.event.eventCode}
                </p>
                <h2 className="mt-1 text-xl font-bold text-navy-950">
                  {attendance.event.title}
                </h2>
                <p className="mt-2 text-sm text-slate-600">
                  Registration closed {formatKarachiDate(attendance.event.registrationEndsAt)}
                  {' · '}
                  Festival clock {attendance.festivalClock ? formatKarachiDate(attendance.festivalClock) : 'not configured'}
                </p>
              </div>
              <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold capitalize text-slate-700">
                Attendance {state.replace('_', ' ')}
              </span>
            </div>

            {attendance.allocation && (
              <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 border-t border-slate-100 pt-4 text-sm text-slate-600">
                <span>{attendance.allocation.venueCode} · {attendance.allocation.venueName}</span>
                <span>{attendance.allocation.programDay}</span>
                <span>
                  {formatKarachiDate(attendance.allocation.sessionStartsAt)}
                  {' – '}
                  {new Intl.DateTimeFormat('en-PK', {
                    timeZone: 'Asia/Karachi',
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: false,
                  }).format(new Date(attendance.allocation.sessionEndsAt))}
                </span>
                <span>Schedule version {attendance.allocation.version}</span>
              </div>
            )}

            {summary && (
              <div className="mt-5 grid gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2 lg:grid-cols-5">
                <SummaryItem label="Confirmed entries" value={summary.confirmedEntryCount} />
                <SummaryItem label="Members" value={summary.confirmedMemberCount} />
                <SummaryItem label="Present" value={summary.presentCount} />
                <SummaryItem label="Absent" value={summary.absentCount} />
                <SummaryItem label="Pending decisions" value={summary.pendingMemberCount} />
              </div>
            )}

            {state === 'not_open' && (
              <div className="mt-5 border-t border-slate-100 pt-4">
                <p className="text-sm text-slate-600">
                  {attendance.canOpen
                    ? 'Registration is closed and the current schedule is valid. Opening attendance snapshots the scheduled session and confirmed rosters.'
                    : !attendance.allocation
                      ? 'A valid published event schedule is required before attendance can open.'
                      : attendance.event.status !== 'published'
                        ? 'Only published events can have attendance opened.'
                        : 'Attendance can open only after the stored festival clock reaches the registration closing time.'}
                </p>
                <Button
                  className="mt-3"
                  disabled={busy || !attendance.canOpen}
                  onClick={handleOpen}
                >
                  <CalendarCheck size={16} aria-hidden="true" />
                  {busy ? 'Opening…' : 'Open attendance'}
                </Button>
              </div>
            )}

            {state === 'open' && (
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                <p className="text-sm text-slate-600">
                  Opened {formatKarachiDate(attendance.event.attendanceOpenedAt)}. Present decisions require a fully settled entry invoice.
                </p>
                <Button
                  disabled={busy || !attendance.canFinalize}
                  onClick={handleFinalize}
                >
                  <ClipboardCheck size={16} aria-hidden="true" />
                  {busy ? 'Saving…' : 'Finalize attendance'}
                </Button>
              </div>
            )}

            {state === 'final' && (
              <p className="mt-5 border-t border-slate-100 pt-4 text-sm font-semibold text-emerald-800">
                Finalized {formatKarachiDate(attendance.event.attendanceFinalizedAt)}. This attendance record is read-only.
              </p>
            )}
          </Card>

          {attendance.records.length ? (
            <div className="space-y-4">
              {attendance.records.map((record) => (
                <Card className="p-5" key={record.id}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="font-bold text-navy-950">
                        Entry roster
                        {record.rosterSnapshot.some(({ isCaptain }) => isCaptain) && (
                          <span className="ml-2 text-sm font-normal text-slate-500">
                            Team captain marked
                          </span>
                        )}
                      </h3>
                      <p className="mt-1 text-xs text-slate-500">
                        {record.venueCode} · {record.programDay} · Allocation v{record.allocationVersion}
                      </p>
                    </div>
                    <div className="text-right text-sm">
                      <p className="font-semibold text-navy-950">
                        {record.invoice
                          ? `Invoice ${record.invoice.status} · PKR ${record.invoice.balancePkr.toLocaleString('en-PK')} outstanding`
                          : 'Invoice unavailable'}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        {record.invoice?.fullySettled
                          ? 'Entry is fully settled'
                          : 'Unsettled entry members must be marked absent'}
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 divide-y divide-slate-100">
                    {record.rosterSnapshot.map((member) => {
                      const decision = record.decisions.find(
                        ({ participant }) => String(participant) === String(member.participant),
                      )
                      return (
                        <div
                          className="flex flex-wrap items-center justify-between gap-3 py-3"
                          key={member.participant}
                        >
                          <div>
                            <p className="font-semibold text-navy-950">
                              {member.name}
                              {member.isCaptain && (
                                <span className="ml-2 rounded-full bg-teal-50 px-2 py-0.5 text-xs text-teal-800">
                                  Captain
                                </span>
                              )}
                            </p>
                            <p className="mt-1 text-xs capitalize text-slate-500">
                              {decision.status}
                              {decision.decidedAt ? ` · ${formatKarachiDate(decision.decidedAt)}` : ''}
                            </p>
                          </div>
                          {state === 'open' && (
                            <div className="flex gap-2">
                              <Button
                                disabled={busy || !record.invoice?.fullySettled || decision.status === 'present'}
                                onClick={() => handleDecision(record, member.participant, 'present')}
                                variant={decision.status === 'present' ? 'primary' : 'secondary'}
                              >
                                <Check size={15} aria-hidden="true" />
                                Present
                              </Button>
                              <Button
                                disabled={busy || decision.status === 'absent'}
                                onClick={() => handleDecision(record, member.participant, 'absent')}
                                variant={decision.status === 'absent' ? 'danger' : 'secondary'}
                              >
                                <X size={15} aria-hidden="true" />
                                Absent
                              </Button>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </Card>
              ))}
            </div>
          ) : state !== 'not_open' ? (
            <Card className="p-8 text-center text-sm text-slate-600">
              No confirmed entries were snapshotted for attendance.
            </Card>
          ) : null}
        </>
      ) : null}
    </section>
  )
}

function SummaryItem({ label, value }) {
  return (
    <div className="rounded-lg bg-slate-50 p-3">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-1 text-lg font-bold text-navy-950">{value}</p>
    </div>
  )
}

export default OrganizerAttendancePage

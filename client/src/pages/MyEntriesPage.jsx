import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import PageHeader from '../components/PageHeader.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import useAuth from '../contexts/useAuth.js'
import { fetchMyEntries, withdrawEntry } from '../services/task2.js'
import { formatKarachiDate } from '../utils/karachiTime.js'

function MyEntriesPage() {
  const { user } = useAuth()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState('')
  const [error, setError] = useState('')

  const loadEntries = useCallback(async () => {
    try {
      setData(await fetchMyEntries())
      setError('')
    } catch (requestError) {
      setError(
        requestError.response?.data?.error?.message ||
          'Unable to load your registration history.',
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    fetchMyEntries()
      .then((result) => {
        if (active) setData(result)
      })
      .catch((requestError) => {
        if (active) {
          setError(
            requestError.response?.data?.error?.message ||
              'Unable to load your registration history.',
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

  async function handleWithdraw(entry) {
    if (!window.confirm(`Withdraw your entry for ${entry.eventCode}?`)) return
    setBusyId(entry._id)
    setError('')
    try {
      await withdrawEntry(entry._id)
      await loadEntries()
    } catch (requestError) {
      setError(
        requestError.response?.data?.error?.message ||
          'Unable to withdraw this entry.',
      )
    } finally {
      setBusyId('')
    }
  }

  return (
    <section>
      <PageHeader
        eyebrow="Participant"
        title="My registrations"
        description="Review your confirmed and waiting entries, past outcomes, and remaining festival allowance."
        actions={
          <Link className="text-sm font-semibold text-teal-700" to="/my-teams">
            Manage competition teams
          </Link>
        }
      />
      {error && <p className="mb-5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">{error}</p>}
      {loading ? (
        <p className="py-12 text-center text-sm text-slate-500">Loading registration history…</p>
      ) : (
        <>
          <Card className="mb-6 flex flex-wrap items-center justify-between gap-4 p-5">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Confirmed festival entries</p>
              <p className="mt-1 text-2xl font-bold text-navy-950">{data?.confirmedCount ?? 0} / 3</p>
            </div>
            <p className="text-sm text-slate-600">
              Remaining allowance: <strong className="text-navy-950">{data?.remainingAllowance ?? 0}</strong>
            </p>
          </Card>
          {data?.entries?.length ? (
            <div className="space-y-3">
              {data.entries.map((entry) => {
                const currentUserId = String(user?._id || user?.id)
                const canWithdraw = entry.entrantType === 'individual'
                  ? String(entry.roster?.[0]?.participant) === currentUserId
                  : String(entry.captain) === currentUserId
                return (
                <Card className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between" key={entry._id}>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link className="font-bold text-navy-950 hover:text-teal-700" to={`/events/${entry.event}`}>
                        {entry.eventCode}
                      </Link>
                      <StatusBadge state={entry.status} />
                      {entry.teamName && <span className="text-sm text-slate-600">{entry.teamName}</span>}
                    </div>
                    <p className="mt-2 text-sm text-slate-600">
                      Submitted {formatKarachiDate(entry.submittedAt)}
                      {entry.confirmedAt ? ` · Confirmed ${formatKarachiDate(entry.confirmedAt)}` : ''}
                    </p>
                    {entry.withdrawal?.reason && (
                      <p className="mt-1 text-sm text-slate-600">Withdrawal reason: {entry.withdrawal.reason}</p>
                    )}
                    <p className="mt-2 text-xs text-slate-500">
                      {entry.roster?.map((member) => member.name).join(', ')}
                    </p>
                  </div>
                  {canWithdraw && ['confirmed', 'waitlisted'].includes(entry.status) && (
                    <Button
                      disabled={busyId === entry._id}
                      onClick={() => handleWithdraw(entry)}
                      variant="danger"
                    >
                      {busyId === entry._id ? 'Withdrawing…' : 'Withdraw'}
                    </Button>
                  )}
                </Card>
                )
              })}
            </div>
          ) : (
            <Card className="p-8 text-center text-sm text-slate-600">
              No registration history yet. <Link className="font-semibold text-teal-700" to="/events">Browse events</Link>
            </Card>
          )}
        </>
      )}
    </section>
  )
}

export default MyEntriesPage

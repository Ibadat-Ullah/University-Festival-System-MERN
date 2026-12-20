import { useEffect, useState } from 'react'
import Button from './Button.jsx'
import { fetchEventJudges, updateEventJudges } from '../services/events.js'

function formatConflict(conflict) {
  const date = conflict.sessionStartsAt
    ? new Intl.DateTimeFormat('en-PK', {
        timeZone: 'Asia/Karachi',
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(conflict.sessionStartsAt))
    : ''
  return `${conflict.conflictingEventCode}${date ? ` · ${date} Pakistan time` : ''}`
}

function EventJudgeAssignments({ event, onCancel, onSaved }) {
  const [judges, setJudges] = useState([])
  const [selectedIds, setSelectedIds] = useState([])
  const [assignedCount, setAssignedCount] = useState(0)
  const [expectedVersion, setExpectedVersion] = useState(0)
  const [locked, setLocked] = useState(false)
  const [lockReason, setLockReason] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [conflicts, setConflicts] = useState([])

  useEffect(() => {
    let active = true
    fetchEventJudges(event._id)
      .then((data) => {
        if (!active) return
        setJudges(data.judges)
        setSelectedIds(data.assignments.map(({ judge }) => judge.id))
        setAssignedCount(data.assignments.length)
        setExpectedVersion(data.expectedVersion)
        setLocked(data.locked)
        setLockReason(data.lockReason)
      })
      .catch((requestError) => {
        if (active) {
          setError(
            requestError.response?.data?.error?.message ||
              'Unable to load judge accounts and assignments.',
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [event._id])

  function toggleJudge(judgeId, checked) {
    setSelectedIds((current) => {
      if (checked) return current.length < 3 ? [...current, judgeId] : current
      return current.filter((id) => id !== judgeId)
    })
  }

  async function handleSubmit(submitEvent) {
    submitEvent.preventDefault()
    setSaving(true)
    setError('')
    setConflicts([])
    try {
      await updateEventJudges(event._id, {
        judgeIds: selectedIds,
        expectedVersion,
      })
      onSaved()
    } catch (requestError) {
      setError(
        requestError.response?.data?.error?.message ||
          'Unable to save judge assignments.',
      )
      setConflicts(requestError.response?.data?.error?.conflicts || [])
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <div className="rounded-lg bg-canvas px-4 py-3 text-sm text-slate-600">
        Select exactly three distinct judges for this competition. An
        unscheduled competition can have its assignments cleared. Assignments
        can otherwise be changed until the first evaluation is submitted.
      </div>
      {loading ? (
        <p className="py-6 text-center text-sm text-slate-500">
          Loading judge accounts…
        </p>
      ) : (
        <fieldset className="space-y-2" disabled={locked}>
          <legend className="mb-2 text-sm font-semibold text-navy-950">
            Judges selected: {selectedIds.length} / 3
          </legend>
          {judges.length ? (
            judges.map((judge) => {
              const checked = selectedIds.includes(judge.id)
              return (
                <label
                  className="flex items-center gap-3 rounded-lg border border-slate-200 px-4 py-3 text-sm"
                  key={judge.id}
                >
                  <input
                    checked={checked}
                    disabled={!checked && selectedIds.length >= 3}
                    onChange={(inputEvent) =>
                      toggleJudge(judge.id, inputEvent.target.checked)
                    }
                    type="checkbox"
                  />
                  <span className="font-medium text-navy-950">{judge.name}</span>
                </label>
              )
            })
          ) : (
            <p className="text-sm text-slate-600">
              No judge accounts are available. Ask an administrator to create judge accounts.
            </p>
          )}
        </fieldset>
      )}
      {locked && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {lockReason === 'evaluation'
            ? 'Assignments are locked because an evaluation has been submitted.'
            : 'Assignments are locked because attendance has opened.'}
        </p>
      )}
      {error && (
        <div
          className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
          role="alert"
        >
          <p>{error}</p>
          {conflicts.length > 0 && (
            <ul className="mt-2 list-inside list-disc space-y-1">
              {conflicts.map((conflict, index) => (
                <li key={`${conflict.conflictingEventId}-${index}`}>
                  {formatConflict(conflict)}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {event.programState !== 'scheduled' && assignedCount > 0 && (
        <p className="text-xs text-slate-500">
          Clear all selections to remove judges from this unscheduled competition.
        </p>
      )}
      <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
        <Button onClick={onCancel} variant="secondary">
          Close
        </Button>
        <Button
          disabled={
            loading ||
            locked ||
            saving ||
            (selectedIds.length !== 3 &&
              !(
                event.programState !== 'scheduled' &&
                assignedCount > 0 &&
                selectedIds.length === 0
              ))
          }
          type="submit"
        >
          {saving
            ? 'Saving…'
            : selectedIds.length === 0 && assignedCount > 0
              ? 'Clear assignments'
              : 'Save assignments'}
        </Button>
      </div>
    </form>
  )
}

export default EventJudgeAssignments

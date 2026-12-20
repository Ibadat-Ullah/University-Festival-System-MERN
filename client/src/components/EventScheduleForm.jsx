import { useEffect, useState } from 'react'
import Button from './Button.jsx'
import FormField, { inputClassName } from './FormField.jsx'
import api from '../services/api.js'
import { fetchVenues } from '../services/venues.js'
import { fetchEventAllocation } from '../services/events.js'
import { toKarachiInput } from '../utils/karachiTime.js'

function getErrorMessage(error) {
  return (
    error.response?.data?.error?.message ||
    error.message ||
    'Unable to load or save this event schedule.'
  )
}

function asTime(value) {
  return value ? toKarachiInput(value).slice(11, 16) : ''
}

function getFestivalDays(startDate, endDate) {
  if (!startDate || !endDate) return []
  const dates = []
  const [year, month, day] = startDate.split('-').map(Number)
  const [endYear, endMonth, endDay] = endDate.split('-').map(Number)
  const current = new Date(Date.UTC(year, month - 1, day))
  const last = Date.UTC(endYear, endMonth - 1, endDay)

  while (current.getTime() <= last) {
    dates.push(current.toISOString().slice(0, 10))
    current.setUTCDate(current.getUTCDate() + 1)
  }
  return dates
}

function formatDay(day) {
  return new Intl.DateTimeFormat('en-PK', {
    timeZone: 'Asia/Karachi',
    dateStyle: 'full',
  }).format(new Date(`${day}T12:00:00+05:00`))
}

function formatFestivalClock(value) {
  if (!value) return 'Not configured'
  return new Intl.DateTimeFormat('en-PK', {
    timeZone: 'Asia/Karachi',
    dateStyle: 'medium',
    timeStyle: 'short',
    hour12: false,
  }).format(new Date(value))
}

function formatConflict(conflict) {
  const details = {
    venue: 'Venue overlap',
    participant: `Participant overlap affecting your entry ${conflict.entryId}`,
    judge: `Judge overlap affecting your assignment ${conflict.assignmentId}`,
  }
  const sessionTime =
    conflict.sessionStartsAt && conflict.sessionEndsAt
      ? new Intl.DateTimeFormat('en-PK', {
          timeZone: 'Asia/Karachi',
          dateStyle: 'medium',
          timeStyle: 'short',
        }).formatRange(
          new Date(conflict.sessionStartsAt),
          new Date(conflict.sessionEndsAt),
        )
      : ''
  return `${details[conflict.type] || 'Schedule conflict'} with ${conflict.conflictingEventCode}${sessionTime ? ` · ${sessionTime} Pakistan time` : ''}`
}

function EventScheduleForm({ event, onCancel, onSubmit }) {
  const [venues, setVenues] = useState([])
  const [days, setDays] = useState([])
  const [festivalClock, setFestivalClock] = useState('')
  const [values, setValues] = useState({
    venueId: event.venueRef?._id || event.venueRef || '',
    programDay: event.programDay || '',
    startTime: asTime(event.sessionStartsAt) || '09:00',
    endTime: asTime(event.sessionEndsAt) || '10:00',
  })
  const [expectedVersion, setExpectedVersion] = useState(event.scheduleVersion || 0)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [conflicts, setConflicts] = useState([])

  useEffect(() => {
    let active = true
    Promise.all([
      fetchVenues(),
      api.get('/settings'),
      fetchEventAllocation(event._id),
    ])
      .then(([venueList, { data: settingsData }, allocationData]) => {
        if (!active) return
        const settings = settingsData.settings
        const allocation = allocationData.allocation
        setVenues(venueList)
        setDays(getFestivalDays(settings.festivalStartDate, settings.festivalEndDate))
        setFestivalClock(settings.festivalClock)
        setValues({
          venueId: allocation?.venue?._id || event.venueRef?._id || event.venueRef || '',
          programDay: allocation?.programDay || event.programDay || settings.festivalStartDate || '',
          startTime:
            asTime(allocation?.sessionStartsAt || event.sessionStartsAt) || '09:00',
          endTime:
            asTime(allocation?.sessionEndsAt || event.sessionEndsAt) || '10:00',
        })
        setExpectedVersion(allocationData.expectedVersion)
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
  }, [event])

  function updateField(field, value) {
    setValues((current) => ({ ...current, [field]: value }))
  }

  async function handleSubmit(submitEvent) {
    submitEvent.preventDefault()
    setSaving(true)
    setError('')
    setConflicts([])
    try {
      await onSubmit({
        ...values,
        expectedVersion,
      })
    } catch (requestError) {
      setError(getErrorMessage(requestError))
      setConflicts(requestError.response?.data?.error?.conflicts || [])
    } finally {
      setSaving(false)
    }
  }

  const requiredSeats =
    event.format === 'Competition' ? event.capacity * 4 : event.capacity

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <div className="rounded-lg bg-canvas px-4 py-3 text-sm text-slate-600">
        <p>
          <strong className="text-navy-950">{event.eventCode}</strong>
          {' · '}
          {event.format} capacity: {event.capacity}
        </p>
        <p className="mt-1">
          This session requires <strong>{requiredSeats}</strong> venue seats.
        </p>
        {event.format === 'Competition' && (
          <p className="mt-1">
            Assign three distinct judges before scheduling this competition.
          </p>
        )}
        <p className="mt-1">
          Stored festival clock: {formatFestivalClock(festivalClock)} (Pakistan time)
        </p>
      </div>
      {loading ? (
        <p className="py-6 text-center text-sm text-slate-500">
          Loading festival dates and active venues…
        </p>
      ) : (
        <>
          {!days.length && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              Festival dates are not configured. Contact an administrator before scheduling.
            </p>
          )}
          {!venues.length && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              No active venues are available. Contact an administrator to add a venue.
            </p>
          )}
          <FormField label="Venue">
            <select
              className={inputClassName}
              onChange={(inputEvent) => updateField('venueId', inputEvent.target.value)}
              required
              value={values.venueId}
            >
              <option value="">Choose an active venue</option>
              {venues.map((venue) => (
                <option key={venue._id} value={venue._id}>
                  {venue.code} — {venue.name} ({venue.seatCount} seats)
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Festival day">
            <select
              className={inputClassName}
              onChange={(inputEvent) => updateField('programDay', inputEvent.target.value)}
              required
              value={values.programDay}
            >
              <option value="">Choose a festival day</option>
              {days.map((day) => (
                <option key={day} value={day}>
                  {formatDay(day)}
                </option>
              ))}
            </select>
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField hint="Pakistan time; hour or half-hour only." label="Session starts">
              <input
                className={inputClassName}
                max="18:00"
                min="09:00"
                onChange={(inputEvent) => updateField('startTime', inputEvent.target.value)}
                required
                step="1800"
                type="time"
                value={values.startTime}
              />
            </FormField>
            <FormField hint="Pakistan time; hour or half-hour only." label="Session ends">
              <input
                className={inputClassName}
                max="18:00"
                min="09:00"
                onChange={(inputEvent) => updateField('endTime', inputEvent.target.value)}
                required
                step="1800"
                type="time"
                value={values.endTime}
              />
            </FormField>
          </div>
        </>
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
                <li key={`${conflict.type}-${conflict.conflictingEventId}-${index}`}>
                  {formatConflict(conflict)}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
        <Button onClick={onCancel} variant="secondary">
          Cancel
        </Button>
        <Button disabled={loading || saving || !venues.length || !days.length} type="submit">
          {saving
            ? 'Saving…'
            : event.programState === 'scheduled'
              ? 'Save schedule'
              : 'Schedule event'}
        </Button>
      </div>
    </form>
  )
}

export default EventScheduleForm

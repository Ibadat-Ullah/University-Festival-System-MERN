import { useState } from 'react'
import Button from './Button.jsx'
import FormField, { inputClassName } from './FormField.jsx'
import { fromKarachiInput, toKarachiInput } from '../utils/karachiTime.js'

function createInitialForm(event) {
  return {
    title: event?.title || '',
    description: event?.description || '',
    format: event?.format || 'Workshop',
    startsAt: toKarachiInput(event?.startsAt),
    endsAt: toKarachiInput(event?.endsAt),
    venue: event?.venue || '',
    capacity: String(event?.capacity ?? 1),
    feePkr: String(event?.feePkr ?? 0),
  }
}

function EventForm({ event, onSubmit, onCancel }) {
  const [form, setForm] = useState(() => createInitialForm(event))
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const registrationOpened =
    event?.status === 'published' && event.state !== 'Upcoming'
  const allocationTermsLocked = event?.programState === 'scheduled'

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }))
  }

  async function handleSubmit(submitEvent) {
    submitEvent.preventDefault()
    setError('')
    setSaving(true)
    try {
      const values = {
        title: form.title,
        description: form.description,
      }
      if (!registrationOpened) {
        Object.assign(values, {
          format: form.format,
          startsAt: fromKarachiInput(form.startsAt),
          endsAt: fromKarachiInput(form.endsAt),
          venue: form.venue,
          capacity: Number(form.capacity),
          feePkr: Number(form.feePkr),
        })
      }
      await onSubmit(values)
    } catch (requestError) {
      setError(
        requestError.response?.data?.error?.message ||
          requestError.message ||
          'Unable to save this event.',
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      {event && (
        <div className="rounded-lg bg-canvas px-4 py-3 text-sm text-slate-600">
          Event code:{' '}
          <span className="font-bold tracking-wide text-navy-900">
            {event.eventCode}
          </span>{' '}
          <span className="ml-1 text-xs">(permanent)</span>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Event title">
          <input
            className={inputClassName}
            maxLength={120}
            minLength={2}
            onChange={(inputEvent) => updateField('title', inputEvent.target.value)}
            required
            value={form.title}
          />
        </FormField>
        <FormField label="Format">
          <select
            className={inputClassName}
            disabled={registrationOpened || allocationTermsLocked}
            onChange={(inputEvent) => updateField('format', inputEvent.target.value)}
            value={form.format}
          >
            <option value="Workshop">Workshop</option>
            <option value="Competition">Competition</option>
          </select>
        </FormField>
      </div>
      <FormField label="Description">
        <textarea
          className={inputClassName}
          maxLength={5000}
          minLength={5}
          onChange={(inputEvent) =>
            updateField('description', inputEvent.target.value)
          }
          required
          rows={4}
          value={form.description}
        />
      </FormField>
      <FormField
        hint="Choose times in Asia/Karachi. Registration windows must close before the first festival day."
        label="Registration opens"
      >
        <input
          className={inputClassName}
          disabled={registrationOpened}
          onChange={(inputEvent) => updateField('startsAt', inputEvent.target.value)}
          required
          type="datetime-local"
          value={form.startsAt}
        />
      </FormField>
      <FormField label="Registration closes">
        <input
          className={inputClassName}
          disabled={registrationOpened}
          onChange={(inputEvent) => updateField('endsAt', inputEvent.target.value)}
          required
          type="datetime-local"
          value={form.endsAt}
        />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField label="Venue">
          <input
            className={inputClassName}
            disabled={registrationOpened || allocationTermsLocked}
            maxLength={200}
            onChange={(inputEvent) => updateField('venue', inputEvent.target.value)}
            required
            value={form.venue}
          />
        </FormField>
        <FormField label="Capacity (1–20)">
          <input
            className={inputClassName}
            disabled={registrationOpened || allocationTermsLocked}
            max="20"
            min="1"
            onChange={(inputEvent) => updateField('capacity', inputEvent.target.value)}
            required
            step="1"
            type="number"
            value={form.capacity}
          />
        </FormField>
      </div>
      <FormField label="Entry fee (PKR 0–6,000)">
        <input
          className={inputClassName}
          disabled={registrationOpened}
          max="6000"
          min="0"
          onChange={(inputEvent) => updateField('feePkr', inputEvent.target.value)}
          required
          step="1"
          type="number"
          value={form.feePkr}
        />
      </FormField>
      <p className="text-xs leading-5 text-slate-500">
        {registrationOpened
          ? 'Registration has opened. Only the title and description can now be edited.'
          : allocationTermsLocked
            ? 'The event format and capacity are fixed after scheduling; move the session from the schedule action.'
            : 'New events are saved as drafts. Publish them when the event details are ready.'}
      </p>
      {error && (
        <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800" role="alert">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
        <Button onClick={onCancel} variant="secondary">
          Cancel
        </Button>
        <Button disabled={saving} type="submit">
          {saving ? 'Saving…' : event ? 'Save changes' : 'Create draft'}
        </Button>
      </div>
    </form>
  )
}

export default EventForm

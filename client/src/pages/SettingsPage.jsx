import { useEffect, useState } from 'react'
import { Clock3, Settings } from 'lucide-react'
import PageHeader from '../components/PageHeader.jsx'
import api from '../services/api.js'
import { fromKarachiInput, toKarachiInput } from '../utils/karachiTime.js'

const initialForm = {
  festivalName: '',
  description: '',
  currency: 'PKR',
  festivalStartDate: '',
  initialClock: '',
}

function getErrorMessage(error) {
  return (
    error.response?.data?.error?.message ||
    'Unable to save festival settings. Please try again.'
  )
}

function formatClock(value) {
  if (!value) return 'Not configured'
  return new Intl.DateTimeFormat('en-PK', {
    timeZone: 'Asia/Karachi',
    dateStyle: 'medium',
    timeStyle: 'short',
    hour12: false,
  }).format(new Date(value))
}

function SettingsPage() {
  const [settings, setSettings] = useState(null)
  const [form, setForm] = useState(initialForm)
  const [nextClock, setNextClock] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true

    api
      .get('/settings')
      .then(({ data }) => {
        if (!active) return
        setSettings(data.settings)
        setForm({
          festivalName: data.settings.festivalName,
          description: data.settings.description,
          currency: data.settings.currency,
          festivalStartDate: data.settings.festivalStartDate || '',
          initialClock: '',
        })
        setNextClock(toKarachiInput(data.settings.festivalClock))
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
  }, [])

  async function handleSave(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const updates = {
        festivalName: form.festivalName,
        description: form.description,
        currency: form.currency,
      }
      if (form.festivalStartDate) {
        updates.festivalStartDate = form.festivalStartDate
      }
      if (!settings?.festivalClock && form.festivalStartDate && form.initialClock) {
        updates.festivalClock = fromKarachiInput(form.initialClock)
      }
      const { data } = await api.patch('/settings', updates)
      setSettings(data.settings)
      setNextClock(toKarachiInput(data.settings.festivalClock))
      setForm((current) => ({
        ...current,
        festivalStartDate: data.settings.festivalStartDate || '',
        initialClock: '',
      }))
      setMessage('Festival settings saved.')
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setSaving(false)
    }
  }

  async function handleAdvance(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const { data } = await api.post('/settings/clock/advance', {
      festivalClock: fromKarachiInput(nextClock),
      })
      setSettings(data.settings)
    setNextClock(toKarachiInput(data.settings.festivalClock))
    setMessage('Festival clock advanced.')
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return <p className="text-sm text-slate-600">Loading festival settings…</p>
  }

  return (
    <section>
      <PageHeader
        eyebrow="Administrator"
        title="Festival settings"
        description="Festival dates and the simulated clock use Asia/Karachi time."
      />

      {error && (
        <p className="mt-5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">
          {error}
        </p>
      )}
      {message && (
        <p className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">
          {message}
        </p>
      )}

      <form
        className="mt-7 space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
        onSubmit={handleSave}
      >
        <div className="flex items-center gap-3">
          <Settings className="text-teal-700" size={20} aria-hidden="true" />
          <h2 className="font-semibold text-slate-900">Festival configuration</h2>
        </div>
        <div className="grid gap-5 md:grid-cols-2">
          <label className="block text-sm font-medium text-slate-700">
            Festival name
            <input
              className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-slate-900"
              maxLength={120}
              minLength={2}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  festivalName: event.target.value,
                }))
              }
              required
              value={form.festivalName}
            />
          </label>
          <label className="block text-sm font-medium text-slate-700">
            Currency (ISO 4217)
            <input
              className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-slate-900 uppercase"
              maxLength={3}
              minLength={3}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  currency: event.target.value.toUpperCase(),
                }))
              }
              pattern="[A-Z]{3}"
              required
              value={form.currency}
            />
          </label>
        </div>
        <label className="block text-sm font-medium text-slate-700">
          Description
          <textarea
            className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-slate-900"
            maxLength={2000}
            onChange={(event) =>
              setForm((current) => ({
                ...current,
                description: event.target.value,
              }))
            }
            rows={3}
            value={form.description}
          />
        </label>
        <div className="grid gap-5 md:grid-cols-2">
          <label className="block text-sm font-medium text-slate-700">
            First festival day
            <input
              className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-slate-900 disabled:bg-slate-100"
              disabled={settings?.datesLocked}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  festivalStartDate: event.target.value,
                }))
              }
              type="date"
              value={form.festivalStartDate}
            />
          </label>
          <div className="text-sm text-slate-700">
            <span className="font-medium">Final festival day</span>
            <p className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5">
              {settings?.festivalEndDate || 'Derived from the first day'}
            </p>
          </div>
        </div>
        {!settings?.festivalClock && (
          <label className="block text-sm font-medium text-slate-700">
            Initial festival clock · Asia/Karachi
            <input
              className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-slate-900 disabled:bg-slate-100 md:max-w-sm"
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  initialClock: event.target.value,
                }))
              }
              required={Boolean(form.festivalStartDate)}
              type="datetime-local"
              value={form.initialClock}
            />
          </label>
        )}
        <p className="text-xs leading-5 text-slate-500">
          The festival spans three consecutive calendar days. Dates cannot be
          changed after the first event is published.
          {settings?.datesLocked && ' The dates are now locked.'}
        </p>
        <button
          className="rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:cursor-wait disabled:opacity-60"
          disabled={saving}
          type="submit"
        >
          {saving ? 'Saving…' : 'Save configuration'}
        </button>
      </form>

      <form
        className="mt-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
        onSubmit={handleAdvance}
      >
        <div className="flex items-center gap-3">
          <Clock3 className="text-teal-700" size={20} aria-hidden="true" />
          <h2 className="font-semibold text-slate-900">Festival clock</h2>
        </div>
        <p className="mt-3 text-sm text-slate-600">
          Current time: <strong>{formatClock(settings?.festivalClock)}</strong>
        </p>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <label className="text-sm font-medium text-slate-700">
            New date and time · Asia/Karachi
            <input
              className="mt-2 block rounded-lg border border-slate-300 px-3 py-2.5 text-slate-900"
              min={toKarachiInput(settings?.festivalClock)}
              onChange={(event) => setNextClock(event.target.value)}
              required
              type="datetime-local"
              value={nextClock}
            />
          </label>
          <button
            className="rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
            disabled={saving || !settings?.festivalClock || !nextClock}
            type="submit"
          >
            Advance clock
          </button>
        </div>
        <p className="mt-3 text-xs leading-5 text-slate-500">
          Select a later time in Asia/Karachi. The clock uses one-minute
          precision and cannot move backwards.
        </p>
      </form>
    </section>
  )
}

export default SettingsPage

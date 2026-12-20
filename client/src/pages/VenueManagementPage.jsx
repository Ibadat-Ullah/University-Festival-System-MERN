import { useEffect, useState } from 'react'
import { Building2, Pencil, Plus, Users } from 'lucide-react'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import FormField, { inputClassName } from '../components/FormField.jsx'
import Modal from '../components/Modal.jsx'
import PageHeader from '../components/PageHeader.jsx'
import { createVenue, fetchVenues, updateVenue } from '../services/venues.js'

function getErrorMessage(error) {
  return (
    error.response?.data?.error?.message ||
    error.message ||
    'Unable to save venue details.'
  )
}

function VenueForm({ venue, onCancel, onSubmit }) {
  const [values, setValues] = useState({
    code: venue?.code || '',
    name: venue?.name || '',
    seatCount: String(venue?.seatCount ?? 1),
  })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  function updateField(field, value) {
    setValues((current) => ({ ...current, [field]: value }))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setSaving(true)
    try {
      await onSubmit({
        code: values.code.trim(),
        name: values.name.trim(),
        seatCount: Number(values.seatCount),
      })
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <FormField
        hint="Use letters, numbers, or hyphens. Codes are stored uppercase."
        label="Venue code"
      >
        <input
          autoComplete="off"
          className={inputClassName}
          maxLength={32}
          minLength={2}
          onChange={(event) => updateField('code', event.target.value)}
          pattern="[A-Za-z0-9-]+"
          required
          value={values.code}
        />
      </FormField>
      <FormField label="Venue name">
        <input
          className={inputClassName}
          maxLength={120}
          minLength={2}
          onChange={(event) => updateField('name', event.target.value)}
          required
          value={values.name}
        />
      </FormField>
      <FormField
        hint="A positive whole number. Reductions below an allocated event's required seats are rejected."
        label="Seat count"
      >
        <input
          className={inputClassName}
          min="1"
          onChange={(event) => updateField('seatCount', event.target.value)}
          required
          step="1"
          type="number"
          value={values.seatCount}
        />
      </FormField>
      {error && (
        <p
          className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
          role="alert"
        >
          {error}
        </p>
      )}
      <div className="flex justify-end gap-3 border-t border-slate-100 pt-4">
        <Button onClick={onCancel} variant="secondary">
          Cancel
        </Button>
        <Button disabled={saving} type="submit">
          {saving ? 'Saving…' : venue ? 'Save venue' : 'Create venue'}
        </Button>
      </div>
    </form>
  )
}

function VenueManagementPage() {
  const [venues, setVenues] = useState([])
  const [editingVenue, setEditingVenue] = useState(null)
  const [createOpen, setCreateOpen] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    let active = true
    fetchVenues()
      .then((result) => {
        if (active) {
          setVenues(result)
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
  }, [refreshKey])

  async function saveVenue(values) {
    const savedVenue = editingVenue
      ? await updateVenue(editingVenue._id, values)
      : await createVenue(values)
    setMessage(editingVenue ? 'Venue updated.' : 'Venue created.')
    setCreateOpen(false)
    setEditingVenue(null)
    setLoading(true)
    setRefreshKey((current) => current + 1)
    setVenues((current) => {
      const exists = current.some((item) => item._id === savedVenue._id)
      return exists
        ? current.map((item) => (item._id === savedVenue._id ? savedVenue : item))
        : [...current, savedVenue].sort((left, right) =>
            left.code.localeCompare(right.code),
          )
    })
  }

  function openCreate() {
    setMessage('')
    setEditingVenue(null)
    setCreateOpen(true)
  }

  function openEdit(venue) {
    setMessage('')
    setCreateOpen(false)
    setEditingVenue(venue)
  }

  function closeForm() {
    setCreateOpen(false)
    setEditingVenue(null)
  }

  return (
    <section>
      <PageHeader
        eyebrow="Administrator"
        title="Venue management"
        description="Create and maintain festival venues. Capacity reductions are checked against each venue's current scheduled events."
        actions={
          <Button onClick={openCreate}>
            <Plus size={17} aria-hidden="true" />
            Add venue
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
      {loading ? (
        <p className="py-12 text-center text-sm text-slate-500">Loading venues…</p>
      ) : venues.length ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {venues.map((venue) => (
            <Card className="p-5" key={venue._id}>
              <div className="flex items-start justify-between gap-4">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                    <Building2 size={19} aria-hidden="true" />
                  </span>
                  <div className="min-w-0">
                    <p className="break-all text-xs font-bold uppercase tracking-wide text-teal-700">
                      {venue.code}
                    </p>
                    <h2 className="mt-1 break-words font-bold text-navy-950">
                      {venue.name}
                    </h2>
                  </div>
                </div>
                <Button
                  aria-label={`Edit ${venue.name}`}
                  className="shrink-0 px-3"
                  onClick={() => openEdit(venue)}
                  variant="secondary"
                >
                  <Pencil size={15} aria-hidden="true" />
                  Edit
                </Button>
              </div>
              <p className="mt-5 flex items-center gap-2 border-t border-slate-100 pt-4 text-sm text-slate-600">
                <Users size={16} className="text-teal-700" aria-hidden="true" />
                <strong className="text-navy-950">{venue.seatCount}</strong>
                seats
              </p>
            </Card>
          ))}
        </div>
      ) : (
        <Card className="p-8 text-center">
          <Building2 className="mx-auto text-teal-700" size={24} aria-hidden="true" />
          <h2 className="mt-3 font-bold text-navy-950">No venues yet</h2>
          <p className="mt-1 text-sm text-slate-600">
            Add a venue before assigning events to the festival program.
          </p>
        </Card>
      )}

      {(createOpen || editingVenue) && (
        <Modal
          onClose={closeForm}
          title={editingVenue ? 'Edit venue' : 'Add venue'}
          size="max-w-xl"
        >
          <VenueForm
            key={editingVenue?._id || 'new-venue'}
            onCancel={closeForm}
            onSubmit={saveVenue}
            venue={editingVenue}
          />
        </Modal>
      )}
    </section>
  )
}

export default VenueManagementPage

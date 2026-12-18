import { useState } from 'react'
import Button from './Button.jsx'
import FormField, { inputClassName } from './FormField.jsx'

function StaffAccountForm({ onSubmit, onCancel }) {
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'organizer',
  })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setSaving(true)
    try {
      await onSubmit(form)
    } catch (requestError) {
      setError(
        requestError.response?.data?.error?.message ||
          requestError.message ||
          'Unable to create the account.',
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <form className="space-y-5" onSubmit={handleSubmit}>
      <p className="text-sm leading-6 text-slate-600">
        The account will use these credentials to sign in. Share the initial
        password with the new staff member through a secure channel.
      </p>
      <FormField label="Full name">
        <input
          autoComplete="name"
          className={inputClassName}
          maxLength={80}
          minLength={2}
          onChange={(event) => updateField('name', event.target.value)}
          required
          value={form.name}
        />
      </FormField>
      <FormField label="Email">
        <input
          autoComplete="email"
          className={inputClassName}
          onChange={(event) => updateField('email', event.target.value)}
          required
          type="email"
          value={form.email}
        />
      </FormField>
      <FormField hint="At least 8 characters." label="Initial password">
        <input
          autoComplete="new-password"
          className={inputClassName}
          maxLength={72}
          minLength={8}
          onChange={(event) => updateField('password', event.target.value)}
          required
          type="password"
          value={form.password}
        />
      </FormField>
      <FormField label="Account role">
        <select
          className={inputClassName}
          onChange={(event) => updateField('role', event.target.value)}
          value={form.role}
        >
          <option value="organizer">Organizer</option>
          <option value="judge">Judge</option>
        </select>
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
          {saving ? 'Creating…' : 'Create staff account'}
        </Button>
      </div>
    </form>
  )
}

export default StaffAccountForm

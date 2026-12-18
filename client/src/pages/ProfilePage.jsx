import { useState } from 'react'
import { Save, UserRound } from 'lucide-react'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import FormField, { inputClassName } from '../components/FormField.jsx'
import PageHeader from '../components/PageHeader.jsx'
import useAuth from '../contexts/useAuth.js'

function ProfilePage() {
  const { user, updateProfile } = useAuth()
  const [name, setName] = useState(user?.name || '')
  const [university, setUniversity] = useState(user?.university || '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  async function handleSubmit(event) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setMessage('')
    try {
      await updateProfile({ name, university })
      setMessage('Your profile has been updated.')
    } catch (requestError) {
      setError(
        requestError.response?.data?.error?.message ||
          'Unable to update your profile.',
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <section>
      <PageHeader
        eyebrow="Participant account"
        title="My profile"
        description="You can update your name and university. Sign-in email and account role are managed separately."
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
      <Card className="max-w-2xl p-6 sm:p-8">
        <div className="mb-6 flex items-center gap-3">
          <span className="flex size-11 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
            <UserRound size={21} aria-hidden="true" />
          </span>
          <div>
            <h2 className="font-bold text-navy-950">Personal details</h2>
            <p className="text-sm text-slate-500">{user?.email}</p>
          </div>
        </div>
        <form className="space-y-5" onSubmit={handleSubmit}>
          <FormField label="Full name">
            <input
              autoComplete="name"
              className={inputClassName}
              maxLength={80}
              minLength={2}
              onChange={(event) => setName(event.target.value)}
              required
              value={name}
            />
          </FormField>
          <FormField label="University">
            <input
              autoComplete="organization"
              className={inputClassName}
              maxLength={160}
              onChange={(event) => setUniversity(event.target.value)}
              required
              value={university}
            />
          </FormField>
          <FormField label="Academic division">
            <input
              className={`${inputClassName} bg-slate-50`}
              readOnly
              value={user?.academicDivision || ''}
            />
          </FormField>
          <div className="border-t border-slate-100 pt-4">
            <Button disabled={saving} type="submit">
              <Save size={16} aria-hidden="true" />
              {saving ? 'Saving…' : 'Save profile'}
            </Button>
          </div>
        </form>
      </Card>
    </section>
  )
}

export default ProfilePage

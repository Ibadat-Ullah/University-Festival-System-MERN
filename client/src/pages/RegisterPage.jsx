import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import useAuth from '../contexts/useAuth.js'

function RegisterPage() {
  const { register } = useAuth()
  const navigate = useNavigate()
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    university: '',
    academicDivision: 'A',
  })
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    setSubmitting(true)
    try {
      await register(form)
      navigate('/', { replace: true })
    } catch (requestError) {
      setError(
        requestError.response?.data?.error?.message ||
          'Unable to create your account. Please try again.',
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="mx-auto max-w-md">
      <p className="text-sm font-semibold uppercase tracking-[0.16em] text-teal-700">
        Join the festival
      </p>
      <h1 className="mt-3 text-3xl font-bold tracking-tight text-slate-950">
        Create an account
      </h1>
      <form
        className="mt-7 space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm"
        onSubmit={handleSubmit}
      >
        <label className="block text-sm font-medium text-slate-700">
          Name
          <input
            autoComplete="name"
            className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-slate-900 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
            onChange={(event) =>
              setForm((current) => ({ ...current, name: event.target.value }))
            }
            required
            minLength={2}
            maxLength={80}
            value={form.name}
          />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          University
          <input
            autoComplete="organization"
            className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-slate-900 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
            maxLength={160}
            onChange={(event) =>
              setForm((current) => ({ ...current, university: event.target.value }))
            }
            required
            value={form.university}
          />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Academic division
          <select
            className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-slate-900 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
            onChange={(event) =>
              setForm((current) => ({
                ...current,
                academicDivision: event.target.value,
              }))
            }
            required
            value={form.academicDivision}
          >
            <option value="A">A</option>
            <option value="B">B</option>
            <option value="C">C</option>
          </select>
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Email
          <input
            autoComplete="email"
            className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-slate-900 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
            onChange={(event) =>
              setForm((current) => ({ ...current, email: event.target.value }))
            }
            required
            type="email"
            value={form.email}
          />
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Password
          <input
            autoComplete="new-password"
            className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-slate-900 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
            onChange={(event) =>
              setForm((current) => ({ ...current, password: event.target.value }))
            }
            required
            minLength={8}
            maxLength={72}
            type="password"
            value={form.password}
          />
        </label>
        <p className="text-xs text-slate-500">
          Public accounts are participants. Organizer, judge, and admin access
          must be assigned by an administrator.
        </p>
        {error && (
          <p className="text-sm text-rose-700" role="alert">
            {error}
          </p>
        )}
        <button
          className="w-full rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:cursor-wait disabled:opacity-60"
          disabled={submitting}
          type="submit"
        >
          {submitting ? 'Creating account…' : 'Create participant account'}
        </button>
        <p className="text-center text-sm text-slate-600">
          Already registered?{' '}
          <Link className="font-semibold text-teal-700" to="/login">
            Sign in
          </Link>
        </p>
      </form>
    </section>
  )
}

export default RegisterPage

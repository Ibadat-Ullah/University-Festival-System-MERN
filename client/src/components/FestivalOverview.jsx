import { useEffect, useState } from 'react'
import Card from './Card.jsx'
import api from '../services/api.js'

function formatFestivalDate(value) {
  if (!value) return 'Not configured'
  return new Intl.DateTimeFormat('en-PK', {
    timeZone: 'Asia/Karachi',
    dateStyle: 'medium',
  }).format(new Date(`${value}T00:00:00+05:00`))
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

function FestivalOverview({ user }) {
  const [settings, setSettings] = useState(null)
  const [publishedCount, setPublishedCount] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    Promise.all([api.get('/settings'), api.get('/events/summary')])
      .then(([settingsResponse, summaryResponse]) => {
        if (!active) return
        setSettings(settingsResponse.data.settings)
        setPublishedCount(summaryResponse.data.totalPublishedEvents)
      })
      .catch((requestError) => {
        if (active) {
          setError(
            requestError.response?.data?.error?.message ||
              'Unable to load festival information.',
          )
        }
      })
    return () => {
      active = false
    }
  }, [])

  return (
    <>
      {error && (
        <p className="mb-5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">
          {error}
        </p>
      )}
      <Card className="mb-5 p-5">
        <h2 className="font-bold text-navy-950">
          {settings?.festivalName || 'Festival information'}
        </h2>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div>
            <dt className="text-xs font-medium text-slate-500">Festival dates</dt>
            <dd className="mt-1 text-sm font-semibold text-navy-950">
              {settings?.festivalStartDate && settings?.festivalEndDate
                ? `${formatFestivalDate(settings.festivalStartDate)} – ${formatFestivalDate(settings.festivalEndDate)}`
                : 'Not configured'}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">Published events</dt>
            <dd className="mt-1 text-sm font-semibold text-navy-950">
              {publishedCount ?? '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">Profile ID</dt>
            <dd className="mt-1 break-all font-mono text-xs font-semibold text-navy-950">
              {user?._id || user?.id || '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">
              Festival clock · Asia/Karachi
            </dt>
            <dd className="mt-1 text-sm font-semibold text-navy-950">
              {formatClock(settings?.festivalClock)}
            </dd>
          </div>
        </dl>
      </Card>
    </>
  )
}

export default FestivalOverview

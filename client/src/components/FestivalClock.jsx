import { useEffect, useState } from 'react'
import { Clock3 } from 'lucide-react'
import Card from './Card.jsx'
import api from '../services/api.js'

function formatClock(value) {
  if (!value) return 'Not configured'
  return new Intl.DateTimeFormat('en-PK', {
    timeZone: 'Asia/Karachi',
    dateStyle: 'medium',
    timeStyle: 'short',
    hour12: false,
  }).format(new Date(value))
}

function FestivalClock() {
  const [clock, setClock] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    api
      .get('/settings')
      .then(({ data }) => {
        if (active) setClock(data.settings.festivalClock)
      })
      .catch((requestError) => {
        if (active) {
          setError(
            requestError.response?.data?.error?.message ||
              'Unable to load the festival clock.',
          )
        }
      })
    return () => {
      active = false
    }
  }, [])

  if (error) {
    return (
      <p className="mb-5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">
        {error}
      </p>
    )
  }

  return (
    <Card className="mb-5 flex items-center gap-3 px-5 py-4">
      <Clock3 className="shrink-0 text-teal-700" size={19} aria-hidden="true" />
      <p className="text-sm text-slate-600">
        Festival clock · Asia/Karachi:{' '}
        <strong className="text-navy-950">{formatClock(clock)}</strong>
      </p>
    </Card>
  )
}

export default FestivalClock

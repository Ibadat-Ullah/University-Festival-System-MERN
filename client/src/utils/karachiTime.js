const timezone = 'Asia/Karachi'

export function formatKarachiDate(value) {
  return new Intl.DateTimeFormat('en-PK', {
    timeZone: timezone,
    dateStyle: 'medium',
    timeStyle: 'short',
    hour12: false,
  }).format(new Date(value))
}

export function toKarachiInput(value) {
  if (!value) return ''
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(value))
  const values = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]))
  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`
}

export function fromKarachiInput(value) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
    throw new Error('Enter a valid event date and time.')
  }
  const date = new Date(`${value}:00+05:00`)
  if (!Number.isFinite(date.getTime())) {
    throw new Error('Enter a valid event date and time.')
  }
  return date.toISOString()
}

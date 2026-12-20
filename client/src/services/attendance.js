import api from './api.js'

export async function fetchEventAttendance(eventId) {
  const { data } = await api.get(`/events/${eventId}/attendance`)
  return data.attendance
}

export async function openEventAttendance(eventId) {
  const { data } = await api.post(`/events/${eventId}/attendance/open`, {})
  return data
}

export async function updateEventAttendance(
  eventId,
  entryId,
  participantId,
  status,
) {
  const { data } = await api.patch(
    `/events/${eventId}/attendance/entries/${entryId}/members/${participantId}`,
    { status },
  )
  return data
}

export async function finalizeEventAttendance(eventId) {
  const { data } = await api.post(`/events/${eventId}/attendance/finalize`, {})
  return data
}

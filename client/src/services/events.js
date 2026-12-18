import api from './api.js'

export async function fetchEvents(params = {}) {
  const { data } = await api.get('/events', { params })
  return data
}

export async function fetchEvent(id) {
  const { data } = await api.get(`/events/${id}`)
  return data.event
}

export async function createEvent(values) {
  const { data } = await api.post('/events', values)
  return data.event
}

export async function updateEvent(id, values) {
  const { data } = await api.patch(`/events/${id}`, values)
  return data.event
}

export async function publishEvent(id) {
  const { data } = await api.post(`/events/${id}/publish`, {})
  return data.event
}

export async function unpublishEvent(id) {
  const { data } = await api.post(`/events/${id}/unpublish`, {})
  return data.event
}

export async function cancelEvent(id) {
  const { data } = await api.post(`/events/${id}/cancel`, {})
  return data.event
}

export async function deleteEvent(id) {
  await api.delete(`/events/${id}`)
}

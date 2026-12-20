import api from './api.js'

export async function fetchPublishedCompetitions() {
  const { data } = await api.get('/results')
  return data
}

export async function fetchCompetitionResults(eventId, version) {
  const { data } = await api.get(`/results/${eventId}`, {
    params: version ? { version } : undefined,
  })
  return data
}

export async function fetchMyCompetitionResults(eventId, version) {
  const { data } = await api.get(`/results/${eventId}/me`, {
    params: version ? { version } : undefined,
  })
  return data
}

export async function publishCompetitionResults(eventId) {
  const { data } = await api.post(`/results/events/${eventId}/publish`, {})
  return data
}

export async function submitCompetitionAppeal(eventId, values) {
  const { data } = await api.post(`/results/events/${eventId}/appeals`, values)
  return data
}

export async function fetchAdminAppeals(params = {}) {
  const { data } = await api.get('/results/admin/appeals', { params })
  return data
}

export async function decideAdminAppeal(appealId, values) {
  const { data } = await api.post(
    `/results/admin/appeals/${appealId}/decision`,
    values,
  )
  return data
}

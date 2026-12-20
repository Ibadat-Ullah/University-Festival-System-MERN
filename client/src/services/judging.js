import api from './api.js'

export async function fetchJudgeDashboard() {
  const { data } = await api.get('/judging')
  return data
}

export async function fetchEvaluation(eventId, entryId) {
  const { data } = await api.get(
    `/judging/events/${eventId}/entries/${entryId}/evaluation`,
  )
  return data
}

export async function saveEvaluationDraft(eventId, entryId, values) {
  const { data } = await api.put(
    `/judging/events/${eventId}/entries/${entryId}/evaluation/draft`,
    values,
  )
  return data
}

export async function submitEvaluation(eventId, entryId, values) {
  const { data } = await api.post(
    `/judging/events/${eventId}/entries/${entryId}/evaluation/submit`,
    values,
  )
  return data
}

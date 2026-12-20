import api from './api.js'

export async function fetchPublicProgram(filters = {}) {
  const { data } = await api.get('/program', { params: filters })
  return data
}

export async function fetchMyTimetable() {
  const { data } = await api.get('/entries/me/timetable')
  return data
}

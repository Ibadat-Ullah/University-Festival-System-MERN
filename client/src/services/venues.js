import api from './api.js'

export async function fetchVenues() {
  const { data } = await api.get('/venues')
  return data.venues
}

export async function createVenue(values) {
  const { data } = await api.post('/venues', values)
  return data.venue
}

export async function updateVenue(id, values) {
  const { data } = await api.patch(`/venues/${id}`, values)
  return data.venue
}

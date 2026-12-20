import api from './api.js'

function announceNotificationChange() {
  window.dispatchEvent(new Event('festival-notifications-updated'))
}

export async function fetchRegistrationSummary(eventId) {
  const { data } = await api.get(`/events/${eventId}/registration-summary`)
  return data
}

export async function fetchMyEntries() {
  const { data } = await api.get('/entries/me')
  return data
}

export async function fetchEntryStatement(entryId) {
  const { data } = await api.get(`/entries/${entryId}/statement`)
  return data.statement
}

export async function submitEntryPayment(entryId, { reference, idempotencyKey }) {
  const { data } = await api.post(`/entries/${entryId}/payments`, {
    reference,
    idempotencyKey,
  })
  announceNotificationChange()
  return data.paymentSubmission
}

export async function registerForEvent(eventId, values = {}) {
  const { data } = await api.post(`/events/${eventId}/entries`, values)
  announceNotificationChange()
  return data.entry
}

export async function withdrawEntry(entryId, reason) {
  const { data } = await api.post(`/entries/${entryId}/withdraw`, {
    ...(reason ? { reason } : {}),
  })
  announceNotificationChange()
  return data
}

export async function fetchMyTeams() {
  const { data } = await api.get('/teams')
  return data.teams
}

export async function createTeam(eventId, name) {
  const { data } = await api.post('/teams', { eventId, name })
  announceNotificationChange()
  return data.team
}

export async function inviteTeamMember(teamId, email) {
  const { data } = await api.post(`/teams/${teamId}/invitations`, { email })
  return data.invitation
}

export async function revokeTeamInvitation(teamId, invitationId) {
  const { data } = await api.post(
    `/teams/${teamId}/invitations/${invitationId}/revoke`,
    {},
  )
  return data.invitation
}

export async function transferTeamCaptain(teamId, participantId) {
  const { data } = await api.patch(`/teams/${teamId}/captain`, { participantId })
  return data.team
}

export async function leaveTeam(teamId) {
  const { data } = await api.delete(`/teams/${teamId}/members/me`)
  return data.team
}

export async function fetchMyInvitations() {
  const { data } = await api.get('/team-invitations', {
    params: { direction: 'all', limit: 100 },
  })
  return data.invitations
}

export async function respondToInvitation(invitationId, decision) {
  const { data } = await api.post(
    `/team-invitations/${invitationId}/${decision}`,
    {},
  )
  announceNotificationChange()
  return data
}

export async function submitTeamEntry(eventId, teamId) {
  const { data } = await api.post(`/events/${eventId}/entries`, { teamId })
  announceNotificationChange()
  return data.entry
}

export async function fetchOwnedEventEntries(eventId) {
  const { data } = await api.get(`/events/${eventId}/entries`)
  return data
}

export async function fetchNotifications(params = {}) {
  const { data } = await api.get('/notifications', { params })
  return data
}

export async function markNotificationRead(notificationId) {
  const { data } = await api.patch(`/notifications/${notificationId}/read`)
  announceNotificationChange()
  return data.notification
}

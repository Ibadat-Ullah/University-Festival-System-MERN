import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import PageHeader from '../components/PageHeader.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import useAuth from '../contexts/useAuth.js'
import { fetchEvents } from '../services/events.js'
import {
  createTeam,
  fetchMyEntries,
  fetchMyInvitations,
  fetchMyTeams,
  inviteTeamMember,
  leaveTeam,
  respondToInvitation,
  revokeTeamInvitation,
  submitTeamEntry,
  transferTeamCaptain,
} from '../services/task2.js'

function MyTeamsPage() {
  const { user } = useAuth()
  const [searchParams] = useSearchParams()
  const requestedEventId = searchParams.get('eventId') || ''
  const [teams, setTeams] = useState([])
  const [invitations, setInvitations] = useState([])
  const [entries, setEntries] = useState([])
  const [competitions, setCompetitions] = useState([])
  const [selectedEvent, setSelectedEvent] = useState(requestedEventId)
  const [teamName, setTeamName] = useState('')
  const [inviteEmails, setInviteEmails] = useState({})
  const [busy, setBusy] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const refresh = useCallback(async () => {
    try {
      const [nextTeams, nextInvitations, nextEntries, eventResult] =
        await Promise.all([
          fetchMyTeams(),
          fetchMyInvitations(),
          fetchMyEntries(),
          fetchEvents({ state: 'Open', format: 'Competition', limit: 100 }),
        ])
      setTeams(nextTeams)
      setInvitations(nextInvitations)
      setEntries(nextEntries.entries)
      setCompetitions(eventResult.events)
    } catch (requestError) {
      setError(
        requestError.response?.data?.error?.message ||
          'Unable to load your teams and invitations.',
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    Promise.all([
      fetchMyTeams(),
      fetchMyInvitations(),
      fetchMyEntries(),
      fetchEvents({ state: 'Open', format: 'Competition', limit: 100 }),
    ])
      .then(([nextTeams, nextInvitations, nextEntries, eventResult]) => {
        if (!active) return
        setTeams(nextTeams)
        setInvitations(nextInvitations)
        setEntries(nextEntries.entries)
        setCompetitions(eventResult.events)
      })
      .catch((requestError) => {
        if (active) {
          setError(
            requestError.response?.data?.error?.message ||
              'Unable to load your teams and invitations.',
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [refresh])

  async function perform(action, successMessage) {
    setBusy(action.key)
    setError('')
    setMessage('')
    try {
      await action.run()
      setMessage(successMessage)
      await refresh()
    } catch (requestError) {
      setError(
        requestError.response?.data?.error?.message ||
          'The team action could not be completed.',
      )
    } finally {
      setBusy('')
    }
  }

  async function handleCreateTeam(event) {
    event.preventDefault()
    await perform(
      {
        key: 'create',
        run: async () => {
          await createTeam(selectedEvent, teamName)
          setTeamName('')
        },
      },
      'Team created. You are the captain.',
    )
  }

  async function handleInvite(team) {
    const email = inviteEmails[team._id]?.trim()
    if (!email) return
    await perform(
      {
        key: `invite-${team._id}`,
        run: async () => {
          await inviteTeamMember(team._id, email)
          setInviteEmails((current) => ({ ...current, [team._id]: '' }))
        },
      },
      'Invitation sent.',
    )
  }

  async function handleSubmitEntry(team) {
    if (!window.confirm(`Submit ${team.name}'s complete roster for ${team.eventCode}?`)) return
    await perform(
      { key: `submit-${team._id}`, run: () => submitTeamEntry(team.event, team._id) },
      'Competition entry submitted.',
    )
  }

  async function handleLeave(team) {
    if (!window.confirm(`Leave ${team.name}? This cannot be undone.`)) return
    await perform(
      { key: `leave-${team._id}`, run: () => leaveTeam(team._id) },
      'You left the team.',
    )
  }

  async function handleCaptainTransfer(team, member) {
    if (!window.confirm(`Transfer captaincy to ${member.name}?`)) return
    await perform(
      {
        key: `captain-${team._id}`,
        run: () => transferTeamCaptain(team._id, member.participant),
      },
      `${member.name} is now team captain.`,
    )
  }

  async function handleInvitation(invitation, decision) {
    const confirmation = decision === 'accept' ? 'Accept' : 'Decline'
    if (!window.confirm(`${confirmation} the invitation to ${invitation.teamName}?`)) return
    await perform(
      {
        key: `${decision}-${invitation._id}`,
        run: () => respondToInvitation(invitation._id, decision),
      },
      decision === 'accept' ? 'Invitation accepted.' : 'Invitation declined.',
    )
  }

  const currentUserId = String(user?._id || user?.id)
  const activeTeamIds = new Set(
    entries
      .filter((entry) => ['confirmed', 'waitlisted'].includes(entry.status))
      .map((entry) => String(entry.team)),
  )

  return (
    <section>
      <PageHeader
        eyebrow="Participant"
        title="Competition teams"
        description="Create a team, manage its accepted roster and invitations, and submit a complete competition entry."
        actions={<Link className="text-sm font-semibold text-teal-700" to="/my-entries">My registrations</Link>}
      />
      {error && <p className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">{error}</p>}
      {message && <p className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">{message}</p>}
      {loading ? (
        <p className="py-12 text-center text-sm text-slate-500">Loading your teams…</p>
      ) : (
        <>
          <Card className="mb-6 p-5">
            <h2 className="font-bold text-navy-950">Create a competition team</h2>
            {competitions.length ? (
              <form className="mt-4 grid gap-4 sm:grid-cols-[minmax(12rem,1fr)_minmax(12rem,1fr)_auto] sm:items-end" onSubmit={handleCreateTeam}>
                <label className="block text-sm font-medium text-slate-700">
                  Open competition
                  <select
                    className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm"
                    onChange={(event) => setSelectedEvent(event.target.value)}
                    required
                    value={selectedEvent}
                  >
                    <option value="">Select a competition</option>
                    {competitions.map((event) => (
                      <option key={event._id} value={event._id}>{event.eventCode} · {event.title}</option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm font-medium text-slate-700">
                  Team name
                  <input
                    className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm"
                    maxLength={80}
                    minLength={2}
                    onChange={(event) => setTeamName(event.target.value)}
                    required
                    value={teamName}
                  />
                </label>
                <Button disabled={!selectedEvent || busy === 'create'} type="submit">{busy === 'create' ? 'Creating…' : 'Create team'}</Button>
              </form>
            ) : (
              <p className="mt-2 text-sm text-slate-600">There are no open competitions accepting teams right now.</p>
            )}
          </Card>

          <section aria-labelledby="team-list-heading">
            <h2 className="mb-3 text-xl font-bold text-navy-950" id="team-list-heading">Your teams</h2>
            {teams.length ? (
              <div className="space-y-4">
                {teams.map((team) => {
                  const captainId = String(team.captain?._id || team.captain)
                  const isCaptain = captainId === currentUserId
                  const locked = Boolean(team.rosterLocked || activeTeamIds.has(String(team._id)))
                  const relatedInvitations = invitations.filter((invitation) => String(invitation.team) === String(team._id))
                  const existingEntry = entries.find((entry) => String(entry.team) === String(team._id))
                  const activeEntry = entries.find((entry) =>
                    String(entry.team) === String(team._id) &&
                    ['confirmed', 'waitlisted'].includes(entry.status),
                  )
                  return (
                    <Card className="p-5" key={team._id}>
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">{team.eventCode}</p>
                          <h3 className="mt-1 text-lg font-bold text-navy-950">{team.name}</h3>
                          <p className="mt-1 text-sm text-slate-600">
                            Captain: {team.members.find((member) => String(member.participant) === captainId)?.name || 'Team captain'}
                          </p>
                        </div>
                        {existingEntry ? <StatusBadge state={existingEntry.status} /> : <span className="text-xs text-slate-500">{locked ? 'Roster locked' : 'Roster open'}</span>}
                      </div>
                      <div className="mt-4 grid gap-4 lg:grid-cols-2">
                        <div>
                          <h4 className="text-sm font-semibold text-navy-950">Accepted roster ({team.members.length}/4)</h4>
                          <ul className="mt-2 space-y-2">
                            {team.members.map((member) => {
                              const memberIsCaptain = String(member.participant) === captainId
                              return (
                                <li className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm" key={member.participant}>
                                  <span>{member.name}{memberIsCaptain ? ' · Captain' : ''} <span className="text-slate-500">({member.academicDivision})</span></span>
                                  {isCaptain && !locked && !memberIsCaptain && (
                                    <Button className="px-2 py-1 text-xs" onClick={() => handleCaptainTransfer(team, member)} variant="secondary">Make captain</Button>
                                  )}
                                </li>
                              )
                            })}
                          </ul>
                          {isCaptain && !locked && (
                            <div className="mt-3 flex flex-wrap gap-2">
                              <input
                                aria-label={`Invite email to ${team.name}`}
                                className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                                onChange={(event) => setInviteEmails((current) => ({ ...current, [team._id]: event.target.value }))}
                                placeholder="participant@example.com"
                                type="email"
                                value={inviteEmails[team._id] || ''}
                              />
                              <Button disabled={busy === `invite-${team._id}`} onClick={() => handleInvite(team)} variant="secondary">Invite</Button>
                            </div>
                          )}
                        </div>
                        <div>
                          <h4 className="text-sm font-semibold text-navy-950">Sent invitations · pending invitations are outstanding</h4>
                          {relatedInvitations.length ? (
                            <ul className="mt-2 space-y-2">
                              {relatedInvitations.map((invitation) => (
                                <li className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-100 px-3 py-2 text-sm" key={invitation._id}>
                                  <span>{invitation.recipientName} · {invitation.status}</span>
                                  {isCaptain && invitation.status === 'pending' && (
                                            <Button disabled={busy === `revoke-${invitation._id}`} onClick={() => {
                                              if (window.confirm(`Revoke the invitation for ${invitation.recipientName}?`)) {
                                                perform({ key: `revoke-${invitation._id}`, run: () => revokeTeamInvitation(team._id, invitation._id) }, 'Invitation revoked.')
                                              }
                                            }} variant="ghost">Revoke</Button>
                                  )}
                                </li>
                              ))}
                            </ul>
                          ) : <p className="mt-2 text-sm text-slate-500">No invitations sent for this team.</p>}
                          <div className="mt-4 flex flex-wrap gap-2">
                            {isCaptain && !locked && team.members.length >= 2 && !activeEntry && (
                              <Button disabled={busy === `submit-${team._id}`} onClick={() => handleSubmitEntry(team)}>
                                {busy === `submit-${team._id}` ? 'Submitting…' : 'Submit competition entry'}
                              </Button>
                            )}
                            {!isCaptain && !locked && (
                              <Button onClick={() => handleLeave(team)} variant="secondary">Leave team</Button>
                            )}
                            {existingEntry && ['confirmed', 'waitlisted'].includes(existingEntry.status) && (
                              <Link className="self-center text-sm font-semibold text-teal-700" to="/my-entries">View entry</Link>
                            )}
                          </div>
                        </div>
                      </div>
                    </Card>
                  )
                })}
              </div>
            ) : (
              <Card className="p-6 text-sm text-slate-600">You are not on any competition teams.</Card>
            )}
          </section>

          <section className="mt-8" aria-labelledby="received-invitations-heading">
            <h2 className="mb-3 text-xl font-bold text-navy-950" id="received-invitations-heading">Invitations received</h2>
            {invitations.filter((item) => String(item.recipient) === currentUserId).length ? (
              <div className="space-y-3">
                {invitations.filter((item) => String(item.recipient) === currentUserId).map((invitation) => (
                  <Card className="flex flex-wrap items-center justify-between gap-3 p-4" key={invitation._id}>
                    <div>
                      <p className="font-semibold text-navy-950">{invitation.teamName} · {invitation.eventCode}</p>
                      <p className="text-sm text-slate-600">Invited by {invitation.senderName} · {invitation.status}</p>
                    </div>
                    {invitation.status === 'pending' && (
                      <div className="flex gap-2">
                        <Button disabled={busy === `accept-${invitation._id}`} onClick={() => handleInvitation(invitation, 'accept')}>Accept</Button>
                        <Button disabled={busy === `decline-${invitation._id}`} onClick={() => handleInvitation(invitation, 'decline')} variant="secondary">Decline</Button>
                      </div>
                    )}
                  </Card>
                ))}
              </div>
            ) : <Card className="p-5 text-sm text-slate-600">No invitations received.</Card>}
          </section>
        </>
      )}
    </section>
  )
}

export default MyTeamsPage

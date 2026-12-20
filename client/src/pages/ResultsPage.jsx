import { useEffect, useRef, useState } from 'react'
import { Award, Clock3, Trophy } from 'lucide-react'
import { useSearchParams } from 'react-router-dom'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import PageHeader from '../components/PageHeader.jsx'
import useAuth from '../contexts/useAuth.js'
import {
  fetchCompetitionResults,
  fetchMyCompetitionResults,
  fetchPublishedCompetitions,
  submitCompetitionAppeal,
} from '../services/results.js'
import { formatKarachiDate } from '../utils/karachiTime.js'

const scoreLabels = [
  ['designAverage', 'Design'],
  ['executionAverage', 'Execution'],
  ['impactAverage', 'Impact'],
  ['weightedTotal', 'Weighted score'],
]

function getErrorMessage(error) {
  return (
    error.response?.data?.error?.message ||
    error.message ||
    'Unable to load competition results.'
  )
}

function ResultsPage() {
  const { user } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedEventId = useRef(searchParams.get('eventId'))
  const requestedVersion = useRef(searchParams.get('version'))
  const [competitions, setCompetitions] = useState([])
  const [eventId, setEventId] = useState(searchParams.get('eventId') || '')
  const [version, setVersion] = useState('')
  const [results, setResults] = useState(null)
  const [myResults, setMyResults] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadedDataKey, setLoadedDataKey] = useState('')
  const [failedDataKey, setFailedDataKey] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [personalError, setPersonalError] = useState('')
  const [personalErrorKey, setPersonalErrorKey] = useState('')
  const [notice, setNotice] = useState('')
  const [criterion, setCriterion] = useState('Design')
  const [grounds, setGrounds] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)

  useEffect(() => {
    let active = true
    fetchPublishedCompetitions()
      .then(({ competitions: values }) => {
        if (!active) return
        setCompetitions(values)
        const requestedId = requestedEventId.current
        const initial = values.find(({ eventId: value }) => value === requestedId)
          ? requestedId
          : values[0]?.eventId || ''
        setEventId(initial)
        const competition = values.find(({ eventId: value }) => value === initial)
        const requestedVersionValue = Number(requestedVersion.current)
        setVersion(
          competition?.versions.some(({ version: item }) => item === requestedVersionValue)
            ? String(requestedVersionValue)
            : String(competition?.latestVersion || ''),
        )
        setError('')
      })
      .catch((requestError) => {
        if (active) setError(getErrorMessage(requestError))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!eventId || !version) return
    let active = true
    const requestKey = `${eventId}:${version}:${user?.role || 'visitor'}:${refreshKey}`
    Promise.all([
      fetchCompetitionResults(eventId, version),
      user?.role === 'participant'
        ? fetchMyCompetitionResults(eventId, version).then(
            (personal) => ({ personal, error: '' }),
            (requestError) => ({
              personal: null,
              error:
                requestError.response?.status === 404
                  ? 'You are not listed on a team in this competition.'
                  : getErrorMessage(requestError),
            }),
          )
        : Promise.resolve({ personal: null, error: '' }),
    ])
      .then(([publicResults, personalResults]) => {
        if (!active) return
        setResults(publicResults)
        setMyResults(personalResults.personal)
        setPersonalError(personalResults.error)
        setPersonalErrorKey(personalResults.error ? requestKey : '')
        setLoadedDataKey(requestKey)
        setFailedDataKey('')
        setError('')
      })
      .catch((requestError) => {
        if (active) {
          setFailedDataKey(requestKey)
          setError(getErrorMessage(requestError))
        }
      })
    return () => {
      active = false
    }
  }, [eventId, user?.role, version, refreshKey])

  function chooseCompetition(nextEventId) {
    const competition = competitions.find(({ eventId: id }) => id === nextEventId)
    setEventId(nextEventId)
    setVersion(String(competition?.latestVersion || ''))
    setError('')
    setSearchParams({ eventId: nextEventId })
  }

  function chooseVersion(nextVersion) {
    setVersion(nextVersion)
    setError('')
    setSearchParams({ eventId, version: nextVersion })
  }

  async function handleAppeal(event) {
    event.preventDefault()
    if (!myResults?.teamEntryId) return
    setSubmitting(true)
    setError('')
    setNotice('')
    try {
      const response = await submitCompetitionAppeal(eventId, {
        entryId: myResults.teamEntryId,
        criterion,
        grounds,
      })
      setNotice(
        `Your ${response.appeal.criterion} appeal was submitted for review.`,
      )
      setGrounds('')
      setRefreshKey((current) => current + 1)
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setSubmitting(false)
    }
  }

  const selectedCompetition = competitions.find(
    ({ eventId: value }) => value === eventId,
  )
  const resultRequestKey = `${eventId}:${version}:${user?.role || 'visitor'}:${refreshKey}`
  const resultLoading =
    Boolean(eventId && version) &&
    loadedDataKey !== resultRequestKey &&
    failedDataKey !== resultRequestKey
  const visibleResults =
    loadedDataKey === resultRequestKey ? results : null
  const visibleMyResults =
    loadedDataKey === resultRequestKey ? myResults : null
  const visiblePersonalError =
    personalErrorKey === resultRequestKey ? personalError : ''
  return (
    <section>
      <PageHeader
        eyebrow="Festival results"
        title="Competition rankings"
        description="Browse published ranking versions. Participants can view their own team result and eligible captains may submit one appeal during the original window."
      />

      {error && (
        <p className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800" role="status">
          {notice}
        </p>
      )}
      {visiblePersonalError && user?.role === 'participant' && (
        <p className="mb-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700" role="status">
          {visiblePersonalError}
        </p>
      )}

      <Card className="mb-5 grid gap-4 p-4 sm:grid-cols-2">
        <label className="block text-sm font-medium text-slate-700">
          Competition
          <select
            className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-navy-950"
            onChange={(event) => chooseCompetition(event.target.value)}
            value={eventId}
          >
            {competitions.length ? (
              competitions.map((competition) => (
                <option key={competition.eventId} value={competition.eventId}>
                  {competition.eventCode} · {competition.title}
                </option>
              ))
            ) : failedDataKey === resultRequestKey ? (
              <Card className="p-8 text-center text-sm text-slate-600">
                This publication could not be loaded. Select another version or return later.
              </Card>
            ) : (
              <option value="">No published competitions</option>
            )}
          </select>
        </label>
        <label className="block text-sm font-medium text-slate-700">
          Publication version
          <select
            className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-navy-950"
            disabled={!selectedCompetition}
            onChange={(event) => chooseVersion(event.target.value)}
            value={version}
          >
            {selectedCompetition?.versions.map((item) => (
              <option key={item.version} value={item.version}>
                Version {item.version} · {formatKarachiDate(item.publishedAt)}
              </option>
            ))}
          </select>
        </label>
      </Card>

      {loading || resultLoading ? (
        <Card className="p-8 text-center text-sm text-slate-500">
          Loading published results…
        </Card>
      ) : visibleResults ? (
        <>
          <Card className="mb-5 flex flex-wrap items-center justify-between gap-4 p-5">
            <div className="flex items-center gap-3">
              <span className="flex size-11 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                <Trophy size={22} aria-hidden="true" />
              </span>
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-teal-700">
                  {visibleResults.event.eventCode} · Version {visibleResults.publication.version}
                </p>
                <h2 className="mt-1 text-lg font-bold text-navy-950">
                  {visibleResults.event.title}
                </h2>
              </div>
            </div>
            <p className="inline-flex items-center gap-2 text-sm text-slate-600">
              <Clock3 size={16} aria-hidden="true" />
              Published {formatKarachiDate(visibleResults.publication.publishedAt)} Pakistan time
            </p>
          </Card>

          {visibleMyResults && (
            <Card className="mb-5 border-teal-200 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wide text-teal-700">
                    Your team ·                     {visibleMyResults.publication.version === visibleMyResults.latestPublicationVersion ? 'Latest version' : `Version ${visibleMyResults.publication.version}`}
                  </p>
                  <h2 className="mt-1 text-xl font-bold text-navy-950">
                    {visibleMyResults.teamResult?.teamName || 'Team result'}
                  </h2>
                </div>
                {visibleMyResults.teamResult && (
                  <span className="rounded-full bg-teal-50 px-3 py-1 text-sm font-bold text-teal-800">
                    Rank {visibleMyResults.teamResult.rank}
                  </span>
                )}
              </div>
              {visibleMyResults.teamResult ? (
                <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {scoreLabels.map(([field, label]) => (
                    <div className="rounded-lg bg-slate-50 p-3" key={field}>
                      <dt className="text-xs font-medium text-slate-500">{label}</dt>
                      <dd className="mt-1 text-lg font-bold text-navy-950">
                        {visibleMyResults.teamResult[field]}
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="mt-3 text-sm text-slate-700">
                  Your team was not ranked: {visibleMyResults.exclusionReason}
                </p>
              )}

              {visibleMyResults.appeal && (
                <div className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
                  <p>
                    Appeal for {visibleMyResults.appeal.criterion} · {visibleMyResults.appeal.status.replaceAll('_', ' ')} · challenged version {visibleMyResults.appeal.challengedVersion}
                  </p>
                  {visibleMyResults.appeal.decisions.map((decision) => (
                    <p className="mt-2 border-t border-slate-200 pt-2" key={decision.version}>
                      Administrative review {decision.version}: {decision.decision}
                      {decision.certifiedScore !== null && ` · certified score ${decision.certifiedScore}`}
                      {' · '}{decision.reason}
                    </p>
                  ))}
                </div>
              )}
              {visibleMyResults.teamResult && visibleMyResults.isCaptain && !visibleMyResults.appeal && (
                <p className="mt-4 text-sm text-slate-600">
                  Appeal window closes {visibleMyResults.appealWindow.closesAt
                    ? formatKarachiDate(visibleMyResults.appealWindow.closesAt)
                    : 'unavailable'} Pakistan time.
                </p>
              )}
              {visibleMyResults.canAppeal ? (
                <form className="mt-4 grid gap-3 border-t border-slate-100 pt-4" onSubmit={handleAppeal}>
                  <h3 className="font-semibold text-navy-950">Appeal one criterion</h3>
                  <label className="block text-sm font-medium text-slate-700">
                    Criterion
                    <select
                      className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-navy-950 sm:max-w-xs"
                      onChange={(event) => setCriterion(event.target.value)}
                      value={criterion}
                    >
                      <option>Design</option>
                      <option>Execution</option>
                      <option>Impact</option>
                    </select>
                  </label>
                  <label className="block text-sm font-medium text-slate-700">
                    Written grounds
                    <textarea
                      className="mt-1.5 min-h-28 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-navy-950"
                      maxLength={2000}
                      minLength={10}
                      onChange={(event) => setGrounds(event.target.value)}
                      required
                      value={grounds}
                    />
                  </label>
                  <div>
                    <Button disabled={submitting || grounds.trim().length < 10} type="submit">
                      <Award size={16} aria-hidden="true" />
                      {submitting ? 'Submitting…' : 'Submit appeal'}
                    </Button>
                  </div>
                </form>
              ) : visibleMyResults.teamResult && visibleMyResults.isCaptain && !visibleMyResults.appeal && (
                <p className="mt-3 text-sm text-amber-800">
                  An appeal can be filed only on the latest version while the original 12-hour festival-time window is open.
                </p>
              )}
            </Card>
          )}

          <Card className="overflow-hidden">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="font-bold text-navy-950">Ranked teams</h2>
              <p className="mt-1 text-xs text-slate-500">
                Published values are rounded for display; ranking uses unrounded scores.
              </p>
            </div>
            {visibleResults.publication.rankings.length ? (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-3">Rank</th>
                      <th className="px-4 py-3">Team</th>
                      <th className="px-4 py-3">Design</th>
                      <th className="px-4 py-3">Execution</th>
                      <th className="px-4 py-3">Impact</th>
                      <th className="px-4 py-3">Weighted score</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {visibleResults.publication.rankings.map((team) => (
                      <tr key={`${team.teamName}:${team.rank}`}>
                        <td className="px-4 py-3 font-bold text-navy-950">{team.rank}</td>
                        <td className="px-4 py-3 font-semibold text-navy-950">{team.teamName}</td>
                        <td className="px-4 py-3">{team.designAverage}</td>
                        <td className="px-4 py-3">{team.executionAverage}</td>
                        <td className="px-4 py-3">{team.impactAverage}</td>
                        <td className="px-4 py-3 font-bold">{team.weightedTotal}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="p-5 text-sm text-slate-600">No teams were ranked in this publication.</p>
            )}
          </Card>

          {visibleResults.publication.excludedTeamCount > 0 && (
            <p className="mt-4 text-sm text-slate-500">
              {visibleResults.publication.excludedTeamCount} team(s) were not ranked. Team-specific explanations are available only to their members.
            </p>
          )}
        </>
      ) : (
        <Card className="p-8 text-center">
          <Award className="mx-auto text-slate-400" size={25} aria-hidden="true" />
          <h2 className="mt-3 font-bold text-navy-950">No published results yet</h2>
          <p className="mt-1 text-sm text-slate-600">
            Published competition rankings will be available here.
          </p>
        </Card>
      )}
    </section>
  )
}

export default ResultsPage

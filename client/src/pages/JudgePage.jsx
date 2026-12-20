import { useEffect, useState } from 'react'
import { CalendarDays, ClipboardCheck, MapPin, Users } from 'lucide-react'
import Card from '../components/Card.jsx'
import Button from '../components/Button.jsx'
import EvaluationEditor from '../components/EvaluationEditor.jsx'
import FestivalClock from '../components/FestivalClock.jsx'
import Modal from '../components/Modal.jsx'
import PageHeader from '../components/PageHeader.jsx'
import useAuth from '../contexts/useAuth.js'
import { fetchJudgeDashboard } from '../services/judging.js'

function formatSession(value) {
  return new Intl.DateTimeFormat('en-PK', {
    timeZone: 'Asia/Karachi',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

function JudgePage() {
  const { user } = useAuth()
  const [assignments, setAssignments] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selectedEvaluation, setSelectedEvaluation] = useState(null)
  const [refreshKey, setRefreshKey] = useState(0)

  useEffect(() => {
    let active = true
    fetchJudgeDashboard()
      .then(({ assignments: results }) => {
        if (active) setAssignments(results)
      })
      .catch((requestError) => {
        if (active) {
          setError(
            requestError.response?.data?.error?.message ||
              'Unable to load your judging assignments.',
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [refreshKey])

  function refreshDashboard() {
    setRefreshKey((current) => current + 1)
  }

  return (
    <section>
      <PageHeader
        eyebrow="Judge portal"
        title="Judging workspace"
        description="Review only the competitions assigned to you, their eligible teams, and your own evaluation progress."
      />
      <FestivalClock />
      {error && (
        <p
          className="mb-5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          role="alert"
        >
          {error}
        </p>
      )}
      <div className="grid gap-5 lg:grid-cols-2">
        <Card className="p-6">
          <h2 className="font-bold text-navy-950">Your account identity</h2>
          <dl className="mt-4 space-y-4 text-sm">
            <div>
              <dt className="text-xs font-medium text-slate-500">Name</dt>
              <dd className="mt-1 font-semibold text-navy-950">{user?.name}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Email</dt>
              <dd className="mt-1 break-all font-semibold text-navy-950">{user?.email}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Account role</dt>
              <dd className="mt-1 font-semibold capitalize text-navy-950">{user?.role}</dd>
            </div>
          </dl>
        </Card>
        <Card className="p-6">
          <div className="flex items-center gap-3">
            <span className="flex size-11 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
              <ClipboardCheck size={22} aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-bold text-navy-950">Evaluation progress</h2>
              <p className="text-sm text-slate-600">
                {assignments.reduce(
                  (count, assignment) => count + assignment.progress.submitted,
                  0,
                )}{' '}
                of{' '}
                {assignments.reduce(
                  (count, assignment) => count + assignment.progress.total,
                  0,
                )}{' '}
                eligible teams submitted
              </p>
            </div>
          </div>
        </Card>
      </div>
      <div className="mt-6 space-y-5">
        {loading ? (
          <Card className="px-6 py-10 text-center text-sm text-slate-500">
            Loading your assignments…
          </Card>
        ) : assignments.length ? (
          assignments.map(({ event, eligibleTeams, progress }) => (
            <Card className="p-6" key={event.id}>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">
                    {event.eventCode} · Judge assignment
                  </p>
                  <h2 className="mt-1 text-xl font-bold text-navy-950">
                    {event.title}
                  </h2>
                </div>
                <span className="rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-800">
                  {progress.submitted} / {progress.total} submitted
                </span>
              </div>
              {event.programState === 'scheduled' ? (
                <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-600">
                  <p className="inline-flex items-center gap-2">
                    <CalendarDays size={16} aria-hidden="true" />
                    {formatSession(event.sessionStartsAt)} –{' '}
                    {formatSession(event.sessionEndsAt)} Pakistan time
                  </p>
                  <p className="inline-flex items-center gap-2">
                    <MapPin size={16} aria-hidden="true" />
                    {event.venue} · Day {event.programDay}
                  </p>
                </div>
              ) : (
                <p className="mt-4 text-sm text-slate-600">
                  Session details are not available yet; this competition is unscheduled.
                </p>
              )}
              <div className="mt-5 border-t border-slate-100 pt-4">
                <h3 className="inline-flex items-center gap-2 font-semibold text-navy-950">
                  <Users size={17} aria-hidden="true" />
                  Eligible teams
                </h3>
                {event.attendanceState !== 'final' ? (
                  <p className="mt-2 text-sm text-slate-600">
                    Team eligibility will appear after attendance is finalized.
                  </p>
                ) : eligibleTeams.length ? (
                  <ul className="mt-3 grid gap-3 md:grid-cols-2">
                    {eligibleTeams.map((team) => (
                      <li
                        className="rounded-lg border border-slate-200 px-4 py-3"
                        key={team.entryId}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="font-semibold text-navy-950">{team.name}</p>
                          <span className="text-xs font-medium capitalize text-slate-600">
                            {team.evaluation.state === 'submitted'
                              ? `Submitted · v${team.evaluation.latestSubmissionVersion}`
                              : team.evaluation.state}
                          </span>
                        </div>
                        <p className="mt-1 text-sm text-slate-600">
                          {team.members.join(', ')}
                        </p>
                        <Button
                          className="mt-3"
                          onClick={() => setSelectedEvaluation({ event, team })}
                          variant="secondary"
                        >
                          {team.evaluation.latestSubmissionVersion > 0
                            ? 'Review or revise scores'
                            : 'Evaluate team'}
                        </Button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-sm text-slate-600">
                    No eligible teams are available for this competition.
                  </p>
                )}
              </div>
            </Card>
          ))
        ) : (
          <Card className="px-6 py-10 text-center">
            <h2 className="font-bold text-navy-950">No assignments yet</h2>
            <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-600">
              Your assigned competitions will appear here when an organizer assigns you.
            </p>
          </Card>
        )}
      </div>
      {selectedEvaluation && (
        <Modal
          onClose={() => setSelectedEvaluation(null)}
          size="max-w-3xl"
          title="Private team evaluation"
        >
          <EvaluationEditor
            event={selectedEvaluation.event}
            key={`${selectedEvaluation.event.id}:${selectedEvaluation.team.entryId}`}
            onChanged={refreshDashboard}
            onClose={() => setSelectedEvaluation(null)}
            team={selectedEvaluation.team}
          />
        </Modal>
      )}
    </section>
  )
}

export default JudgePage

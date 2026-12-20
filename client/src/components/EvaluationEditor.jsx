import { useEffect, useState } from 'react'
import Button from './Button.jsx'
import FormField, { inputClassName } from './FormField.jsx'
import {
  fetchEvaluation,
  saveEvaluationDraft,
  submitEvaluation,
} from '../services/judging.js'

const criteria = [
  { key: 'design', label: 'Design' },
  { key: 'execution', label: 'Execution' },
  { key: 'impact', label: 'Impact' },
]

function asInput(value) {
  return value === null || value === undefined ? '' : String(value)
}

function formatFestivalTime(value) {
  return new Intl.DateTimeFormat('en-PK', {
    timeZone: 'Asia/Karachi',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

function validateInputScores(scores) {
  return criteria.every(({ key }) => {
    if (scores[key] === '') return true
    const value = Number(scores[key])
    return Number.isInteger(value) && value >= 0 && value <= 100
  })
}

function serializeScores(scores) {
  return Object.fromEntries(
    criteria.map(({ key }) => [
      key,
      scores[key] === '' ? null : Number(scores[key]),
    ]),
  )
}

function EvaluationEditor({ event, team, onClose, onChanged }) {
  const [scores, setScores] = useState({
    design: '',
    execution: '',
    impact: '',
  })
  const [history, setHistory] = useState([])
  const [expectedVersion, setExpectedVersion] = useState(0)
  const [expectedRevision, setExpectedRevision] = useState(0)
  const [published, setPublished] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  useEffect(() => {
    let active = true
    fetchEvaluation(event.id, team.entryId)
      .then(({ evaluation, history: versions, published: isPublished }) => {
        if (!active) return
        setScores({
          design: asInput(evaluation.scores?.design),
          execution: asInput(evaluation.scores?.execution),
          impact: asInput(evaluation.scores?.impact),
        })
        setExpectedVersion(evaluation.latestSubmissionVersion)
        setExpectedRevision(evaluation.revision)
        setHistory(versions)
        setPublished(isPublished)
      })
      .catch((requestError) => {
        if (active) {
          setError(
            requestError.response?.data?.error?.message ||
              'Unable to load this evaluation.',
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [event.id, team.entryId])

  function setScore(key, value) {
    setScores((current) => ({ ...current, [key]: value }))
  }

  async function handleSaveDraft() {
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const { evaluation } = await saveEvaluationDraft(
        event.id,
        team.entryId,
        {
          scores: serializeScores(scores),
          expectedVersion,
          expectedRevision,
        },
      )
      setExpectedVersion(evaluation.latestSubmissionVersion)
      setExpectedRevision(evaluation.revision)
      setMessage('Private draft saved. Previously submitted scores are unchanged.')
      onChanged()
    } catch (requestError) {
      setError(
        requestError.response?.data?.error?.message ||
          'Unable to save this draft.',
      )
    } finally {
      setSaving(false)
    }
  }

  async function handleSubmit() {
    setSaving(true)
    setError('')
    setMessage('')
    try {
      const { submission, revision } = await submitEvaluation(event.id, team.entryId, {
        expectedVersion,
        expectedRevision,
      })
      setHistory((current) => [...current, submission])
      setExpectedVersion(submission.version)
      setExpectedRevision(revision)
      setMessage(`Evaluation version ${submission.version} submitted.`)
      onChanged()
    } catch (requestError) {
      setError(
        requestError.response?.data?.error?.message ||
          'Unable to submit this evaluation.',
      )
    } finally {
      setSaving(false)
    }
  }

  const validScores = validateInputScores(scores)
  const completeScores = criteria.every(
    ({ key }) => scores[key] !== '' && Number.isInteger(Number(scores[key])),
  )

  return (
    <div className="space-y-5">
      <div className="rounded-lg bg-canvas px-4 py-3 text-sm text-slate-600">
        <p className="font-semibold text-navy-950">
          {event.eventCode} · {team.name}
        </p>
        <p className="mt-1">
          Drafts and submitted versions are visible only to you. Submitting
          creates an immutable version; later drafts never replace it.
        </p>
      </div>
      {loading ? (
        <p className="py-6 text-center text-sm text-slate-500">
          Loading your private evaluation…
        </p>
      ) : (
        <>
          {published && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              Results have been published. This evaluation is read-only.
            </p>
          )}
          <div className="grid gap-4 sm:grid-cols-3">
            {criteria.map(({ key, label }) => (
              <FormField hint="Whole number from 0 to 100." key={key} label={label}>
                <input
                  className={inputClassName}
                  disabled={published || saving}
                  max="100"
                  min="0"
                  onChange={(inputEvent) => setScore(key, inputEvent.target.value)}
                  step="1"
                  type="number"
                  value={scores[key]}
                />
              </FormField>
            ))}
          </div>
          {error && (
            <p
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800"
              role="alert"
            >
              {error}
            </p>
          )}
          {message && (
            <p
              className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800"
              role="status"
            >
              {message}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-3">
            <Button onClick={onClose} variant="secondary">
              Close
            </Button>
            {!published && (
              <>
                <Button
                  disabled={saving || !validScores}
                  onClick={handleSaveDraft}
                  variant="secondary"
                >
                  {saving ? 'Saving…' : 'Save private draft'}
                </Button>
                <Button
                  disabled={saving || !validScores || !completeScores}
                  onClick={handleSubmit}
                >
                  {saving ? 'Saving…' : 'Submit scores'}
                </Button>
              </>
            )}
          </div>
          <section className="border-t border-slate-200 pt-5">
            <h3 className="font-bold text-navy-950">Your submitted versions</h3>
            {history.length ? (
              <ol className="mt-3 space-y-3">
                {history.map((version) => (
                  <li
                    className="rounded-lg border border-slate-200 px-4 py-3"
                    key={version.version}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold text-navy-950">
                        Version {version.version}
                      </p>
                      <p className="text-xs text-slate-500">
                        {formatFestivalTime(version.submittedAt)} Pakistan time
                      </p>
                    </div>
                    <dl className="mt-3 grid grid-cols-3 gap-3 text-sm">
                      {criteria.map(({ key, label }) => (
                        <div key={key}>
                          <dt className="text-xs text-slate-500">{label}</dt>
                          <dd className="font-semibold text-navy-950">
                            {version.scores[key]} / 100
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-2 text-sm text-slate-600">
                You have not submitted scores for this team yet.
              </p>
            )}
          </section>
        </>
      )}
    </div>
  )
}

export default EvaluationEditor

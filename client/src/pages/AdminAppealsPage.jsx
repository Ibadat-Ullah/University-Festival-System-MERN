import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, RefreshCw, Shield, X } from 'lucide-react'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import PageHeader from '../components/PageHeader.jsx'
import { decideAdminAppeal, fetchAdminAppeals } from '../services/results.js'
import { formatKarachiDate } from '../utils/karachiTime.js'

function getErrorMessage(error) {
  return (
    error.response?.data?.error?.message ||
    error.message ||
    'Unable to manage appeals.'
  )
}

function AdminAppealsPage() {
  const [appeals, setAppeals] = useState([])
  const [decisions, setDecisions] = useState({})
  const [reasons, setReasons] = useState({})
  const [scores, setScores] = useState({})
  const [busyId, setBusyId] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const requestKeys = useRef(new Map())

  const loadAppeals = useCallback(async () => {
    setLoading(true)
    try {
      const result = await fetchAdminAppeals()
      setAppeals(result.appeals)
      setError('')
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    fetchAdminAppeals()
      .then(({ appeals: results }) => {
        if (active) {
          setAppeals(results)
          setError('')
        }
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
  }, [refreshKey])

  async function handleDecision(appeal, decision) {
    const reason = (reasons[appeal.id] || '').trim()
    if (reason.length < 5) {
      setError('Enter an administrative decision reason of at least five characters.')
      return
    }
    const rawScore = scores[appeal.id] ?? ''
    const certifiedScore = Number(rawScore)
    if (
      decision === 'accepted' &&
      (rawScore === '' ||
        !Number.isInteger(certifiedScore) ||
        certifiedScore < 0 ||
        certifiedScore > 100)
    ) {
      setError('Enter a certified whole-number score from 0 to 100.')
      return
    }
    const requestIdentity = [
      appeal.id,
      appeal.currentPublicationVersion,
      decision,
      reason,
      decision === 'accepted' ? certifiedScore : '',
    ].join(':')
    let idempotencyKey = requestKeys.current.get(requestIdentity)
    if (!idempotencyKey) {
      idempotencyKey = crypto.randomUUID()
      requestKeys.current.set(requestIdentity, idempotencyKey)
    }
    setBusyId(appeal.id)
    setError('')
    setNotice('')
    try {
      const result = await decideAdminAppeal(appeal.id, {
        decision,
        reason,
        ...(decision === 'accepted' ? { certifiedScore } : {}),
        expectedPublicationVersion: appeal.currentPublicationVersion,
        idempotencyKey,
      })
      if (result.needsFreshReview) {
        requestKeys.current.delete(requestIdentity)
        setNotice(result.message)
      } else {
        requestKeys.current.delete(requestIdentity)
        setNotice(
          decision === 'accepted'
            ? `Appeal accepted. Results version ${result.publication?.version} was published.`
            : 'Appeal rejected. The published ranking remains unchanged.',
        )
        setReasons((current) => ({ ...current, [appeal.id]: '' }))
        setScores((current) => ({ ...current, [appeal.id]: '' }))
      }
      setRefreshKey((current) => current + 1)
    } catch (requestError) {
      setError(getErrorMessage(requestError))
      if (requestError.response?.status === 409) {
        setRefreshKey((current) => current + 1)
      }
    } finally {
      setBusyId('')
    }
  }

  return (
    <section>
      <PageHeader
        eyebrow="Administrator"
        title="Result appeals"
        description="Review captain appeals against the current published version. Accepted decisions certify a different whole-number average and publish a complete new ranking version."
        actions={
          <Button disabled={loading} onClick={loadAppeals} variant="secondary">
            <RefreshCw size={16} aria-hidden="true" />
            Refresh
          </Button>
        }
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

      {loading ? (
        <Card className="p-8 text-center text-sm text-slate-500">
          Loading appeal records…
        </Card>
      ) : appeals.length ? (
        <div className="space-y-4">
          {appeals.map((appeal) => {
            const decision = decisions[appeal.id] || 'rejected'
            const canDecide =
              appeal.currentPublicationVersion &&
              (appeal.status === 'submitted' ||
                appeal.status === 'needs_review' ||
                appeal.needsFreshReview)
            return (
              <Card className="p-5" key={appeal.id}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-bold uppercase tracking-wide text-teal-700">
                      {appeal.event?.eventCode} · {appeal.criterion} appeal
                    </p>
                    <h2 className="mt-1 text-lg font-bold text-navy-950">
                      {appeal.teamName}
                    </h2>
                    <p className="mt-1 text-sm text-slate-600">
                      Captain: {appeal.captain.name} · {appeal.captain.email}
                    </p>
                  </div>
                  <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold capitalize text-amber-900">
                    {appeal.needsFreshReview ? 'Needs fresh review' : appeal.status.replaceAll('_', ' ')}
                  </span>
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                  <div className="rounded-lg bg-slate-50 p-3">
                    <p className="text-xs text-slate-500">Challenged version / average</p>
                    <p className="mt-1 font-semibold text-navy-950">
                      v{appeal.challengedVersion} · {appeal.challengedAverage}
                    </p>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <p className="text-xs text-slate-500">Current version / average</p>
                    <p className="mt-1 font-semibold text-navy-950">
                      v{appeal.currentPublicationVersion} · {appeal.currentAverage || 'Not ranked'}
                    </p>
                  </div>
                  <div className="rounded-lg bg-slate-50 p-3">
                    <p className="text-xs text-slate-500">Submitted</p>
                    <p className="mt-1 font-semibold text-navy-950">
                      {formatKarachiDate(appeal.submittedAt)} Pakistan time
                    </p>
                  </div>
                </div>

                <div className="mt-4 rounded-lg border border-slate-200 p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Written grounds
                  </p>
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">
                    {appeal.grounds}
                  </p>
                </div>

                {appeal.decisionHistory.length > 0 && (
                  <details className="mt-4">
                    <summary className="cursor-pointer text-sm font-semibold text-teal-700">
                      Decision history ({appeal.decisionHistory.length})
                    </summary>
                    <ol className="mt-3 space-y-3">
                      {appeal.decisionHistory.map((item) => (
                        <li className="rounded-lg bg-slate-50 p-3 text-sm" key={item.version}>
                          <p className="font-semibold capitalize text-navy-950">
                            Review {item.version}: {item.decision}
                            {item.certifiedScore !== null && ` · certified ${item.certifiedScore}`}
                          </p>
                          <p className="mt-1 text-slate-700">{item.reason}</p>
                          <p className="mt-1 text-xs text-slate-500">
                            {item.decidedBy} · reviewed v{item.reviewedPublicationVersion} · {formatKarachiDate(item.festivalAt)}
                          </p>
                        </li>
                      ))}
                    </ol>
                  </details>
                )}

                {appeal.needsFreshReview && (
                  <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                    A newer ranking superseded the previous review. Examine the current average above and submit a fresh decision for version {appeal.currentPublicationVersion}.
                  </p>
                )}

                {canDecide ? (
                  <div className="mt-4 grid gap-3 border-t border-slate-100 pt-4">
                    <label className="block text-sm font-medium text-slate-700">
                      Decision
                      <select
                        className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-navy-950 sm:max-w-xs"
                        onChange={(event) =>
                          setDecisions((current) => ({
                            ...current,
                            [appeal.id]: event.target.value,
                          }))
                        }
                        value={decision}
                      >
                        <option value="rejected">Reject</option>
                        <option value="accepted">Accept</option>
                      </select>
                    </label>
                    {decision === 'accepted' && (
                      <label className="block text-sm font-medium text-slate-700">
                        Certified whole-number average (0–100)
                        <input
                          className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3 py-2.5 text-navy-950 sm:max-w-xs"
                          max="100"
                          min="0"
                          onChange={(event) =>
                            setScores((current) => ({
                              ...current,
                              [appeal.id]: event.target.value,
                            }))
                          }
                          step="1"
                          type="number"
                          value={scores[appeal.id] ?? ''}
                        />
                      </label>
                    )}
                    <label className="block text-sm font-medium text-slate-700">
                      Administrative reasons
                      <textarea
                        className="mt-1.5 min-h-24 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-navy-950"
                        maxLength={2000}
                        minLength={5}
                        onChange={(event) =>
                          setReasons((current) => ({
                            ...current,
                            [appeal.id]: event.target.value,
                          }))
                        }
                        required
                        value={reasons[appeal.id] || ''}
                      />
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        disabled={busyId === appeal.id}
                        onClick={() => handleDecision(appeal, decision)}
                        variant={decision === 'accepted' ? 'primary' : 'danger'}
                      >
                        {decision === 'accepted' ? (
                          <Check size={16} aria-hidden="true" />
                        ) : (
                          <X size={16} aria-hidden="true" />
                        )}
                        {busyId === appeal.id ? 'Saving decision…' : `Confirm ${decision}`}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <p className="mt-4 inline-flex items-center gap-2 text-sm text-slate-500">
                    <Shield size={16} aria-hidden="true" />
                    This appeal has been decided for the current publication.
                  </p>
                )}
              </Card>
            )
          })}
        </div>
      ) : (
        <Card className="p-8 text-center">
          <h2 className="font-bold text-navy-950">No appeals submitted</h2>
          <p className="mt-1 text-sm text-slate-600">
            Captain appeals will appear here for administrative review.
          </p>
        </Card>
      )}
    </section>
  )
}

export default AdminAppealsPage

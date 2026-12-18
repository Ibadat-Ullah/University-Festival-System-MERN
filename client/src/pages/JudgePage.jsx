import { ClipboardCheck } from 'lucide-react'
import Card from '../components/Card.jsx'
import FestivalClock from '../components/FestivalClock.jsx'
import PageHeader from '../components/PageHeader.jsx'
import useAuth from '../contexts/useAuth.js'

function JudgePage() {
  const { user } = useAuth()

  return (
    <section>
      <PageHeader
        eyebrow="Judge portal"
        title="Judging workspace"
        description="Your judge access is active. This workspace is limited to your own account and public festival events."
      />
      <FestivalClock />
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
        <Card className="px-6 py-10 text-center">
          <span className="mx-auto flex size-12 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
            <ClipboardCheck size={23} aria-hidden="true" />
          </span>
          <h2 className="mt-4 font-bold text-navy-950">No assignments yet</h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-600">
            Event judging assignments will appear here when an administrator
            assigns them to your account.
          </p>
        </Card>
      </div>
    </section>
  )
}

export default JudgePage

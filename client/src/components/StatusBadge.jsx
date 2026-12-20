const stateClasses = {
  Upcoming: 'bg-sky-50 text-sky-800 ring-sky-200',
  Open: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  Closed: 'bg-slate-100 text-slate-600 ring-slate-200',
  Cancelled: 'bg-rose-50 text-rose-800 ring-rose-200',
  Draft: 'bg-amber-50 text-amber-800 ring-amber-200',
  confirmed: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
  waitlisted: 'bg-amber-50 text-amber-800 ring-amber-200',
  withdrawn: 'bg-slate-100 text-slate-600 ring-slate-200',
  expired: 'bg-rose-50 text-rose-800 ring-rose-200',
}

function StatusBadge({ state }) {
  const classes = stateClasses[state] || stateClasses.Draft
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${classes}`}
    >
      {state}
    </span>
  )
}

export default StatusBadge

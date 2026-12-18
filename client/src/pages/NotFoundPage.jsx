import { Link } from 'react-router-dom'

function NotFoundPage() {
  return (
    <section className="py-16 text-center">
      <p className="text-sm font-semibold uppercase tracking-[0.16em] text-teal-700">
        404
      </p>
      <h1 className="mt-3 text-3xl font-bold text-slate-950">
        Page not found
      </h1>
      <Link
        to="/"
        className="mt-5 inline-flex rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-700"
      >
        Return to overview
      </Link>
    </section>
  )
}

export default NotFoundPage

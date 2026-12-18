import {
  CalendarDays,
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Settings,
  Shield,
  Ticket,
  Users,
  UserRound,
} from 'lucide-react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { useState } from 'react'
import useAuth from '../contexts/useAuth.js'

function AppLayout() {
  const { user, logout, sessionError } = useAuth()
  const [logoutError, setLogoutError] = useState('')
  const isManager = user?.role === 'organizer'
  const navigation = [
    { to: '/', label: 'Home', icon: LayoutDashboard, end: true },
    { to: '/events', label: 'Events', icon: CalendarDays },
    ...(user?.role === 'participant'
      ? [{ to: '/profile', label: 'My profile', icon: UserRound }]
      : []),
    ...(isManager
      ? [{ to: '/manage/events', label: 'Manage events', icon: ClipboardList }]
      : []),
    ...(user?.role === 'admin'
      ? [
          { to: '/users', label: 'Users', icon: Users },
          { to: '/settings', label: 'Festival settings', icon: Settings },
        ]
      : []),
    ...(user?.role === 'judge'
      ? [{ to: '/judging', label: 'Judging workspace', icon: Shield }]
      : []),
  ]

  async function handleLogout() {
    setLogoutError('')
    try {
      await logout()
    } catch (error) {
      setLogoutError(
        error.response?.data?.error?.message || 'Unable to sign out right now.',
      )
    }
  }

  return (
    <div className="min-h-screen bg-canvas md:flex">
      <aside className="flex w-full flex-col bg-navy-950 px-4 py-4 text-white md:sticky md:top-0 md:h-screen md:w-64 md:shrink-0 md:px-5 md:py-6">
        <Link className="mb-5 flex items-center gap-3 md:mb-10" to="/">
          <span className="flex size-10 items-center justify-center rounded-xl bg-teal-500 text-navy-950">
            <Ticket size={21} aria-hidden="true" />
          </span>
          <span>
            <span className="block text-sm font-bold tracking-wide">Festival</span>
            <span className="block text-xs text-slate-300">Management suite</span>
          </span>
        </Link>
        <nav
          aria-label="Main navigation"
          className="-mx-1 flex gap-1 overflow-x-auto pb-2 md:mx-0 md:flex-col md:overflow-visible md:pb-0"
        >
          {navigation.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              className={({ isActive }) =>
                `flex shrink-0 items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition ${
                  isActive
                    ? 'bg-white/10 text-white ring-1 ring-inset ring-white/10'
                    : 'text-slate-300 hover:bg-white/5 hover:text-white'
                }`
              }
              end={end}
              key={to}
              to={to}
            >
              <Icon size={18} aria-hidden="true" />
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="mt-4 flex items-center gap-3 border-t border-white/10 pt-4 md:mt-auto md:pt-5">
          {user ? (
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{user.name}</p>
              <p className="text-xs capitalize text-slate-300">{user.role}</p>
            </div>
          ) : null}
          {user ? (
            <button
              className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-slate-300 hover:bg-white/10 hover:text-white"
              onClick={handleLogout}
              type="button"
            >
              <LogOut size={17} aria-hidden="true" />
              Sign Out
            </button>
          ) : (
            <div className="flex w-full flex-col gap-2">
              <Link
                className="rounded-lg px-3 py-2 text-center text-sm font-semibold text-teal-300 hover:bg-white/5 hover:text-teal-200"
                to="/login"
              >
                Sign in
              </Link>
              <Link
                className="w-full rounded-lg bg-teal-500 px-3 py-2 text-center text-sm font-semibold text-navy-950 hover:bg-teal-400"
                to="/register"
              >
                Create account
              </Link>
            </div>
          )}
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-4 py-7 sm:px-6 md:px-10 md:py-10">
        <div className="mx-auto max-w-7xl">
          {(sessionError || logoutError) && (
            <p
              className="mb-5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
              role="alert"
            >
              {logoutError || sessionError}
            </p>
          )}
          <Outlet />
        </div>
      </main>
    </div>
  )
}

export default AppLayout

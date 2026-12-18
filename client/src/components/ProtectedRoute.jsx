import { Navigate, Outlet, useLocation } from 'react-router-dom'
import useAuth from '../contexts/useAuth.js'

function ProtectedRoute({ roles }) {
  const { user, loading } = useAuth()
  const location = useLocation()

  if (loading) {
    return <p className="p-8 text-center text-sm text-slate-600">Checking session…</p>
  }
  if (!user) {
    return <Navigate to="/login" state={{ from: location }} replace />
  }
  if (roles && !roles.includes(user.role)) {
    return <Navigate to="/" replace />
  }
  return <Outlet />
}

export default ProtectedRoute

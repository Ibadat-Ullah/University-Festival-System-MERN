import useAuth from '../contexts/useAuth.js'
import AdminDashboardPage from './AdminDashboardPage.jsx'
import HomePage from './HomePage.jsx'
import JudgePage from './JudgePage.jsx'
import OrganizerDashboardPage from './OrganizerDashboardPage.jsx'
import ParticipantDashboardPage from './ParticipantDashboardPage.jsx'

function DashboardPage() {
  const { user } = useAuth()
  if (!user) return <HomePage />
  if (user.role === 'participant') return <ParticipantDashboardPage />
  if (user.role === 'organizer') return <OrganizerDashboardPage />
  if (user.role === 'admin') return <AdminDashboardPage />
  return <JudgePage />
}

export default DashboardPage

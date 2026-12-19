import { Navigate, Route, Routes } from 'react-router-dom'
import AppLayout from './components/AppLayout.jsx'
import ProtectedRoute from './components/ProtectedRoute.jsx'
import DashboardPage from './pages/DashboardPage.jsx'
import EventsPage from './pages/EventsPage.jsx'
import EventDetailsPage from './pages/EventDetailsPage.jsx'
import LoginPage from './pages/LoginPage.jsx'
import JudgePage from './pages/JudgePage.jsx'
import ManageEventsPage from './pages/ManageEventsPage.jsx'
import MyEntriesPage from './pages/MyEntriesPage.jsx'
import MyTeamsPage from './pages/MyTeamsPage.jsx'
import NotificationsPage from './pages/NotificationsPage.jsx'
import NotFoundPage from './pages/NotFoundPage.jsx'
import OrganizerEntriesPage from './pages/OrganizerEntriesPage.jsx'
import ProfilePage from './pages/ProfilePage.jsx'
import RegisterPage from './pages/RegisterPage.jsx'
import SettingsPage from './pages/SettingsPage.jsx'
import UsersPage from './pages/UsersPage.jsx'

function App() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<DashboardPage />} />
        <Route path="events" element={<EventsPage />} />
        <Route path="events/:eventId" element={<EventDetailsPage />} />
        <Route path="login" element={<LoginPage />} />
        <Route path="register" element={<RegisterPage />} />
        <Route element={<ProtectedRoute roles={['organizer']} />}>
          <Route path="manage/events" element={<ManageEventsPage />} />
          <Route path="manage/enrollment" element={<OrganizerEntriesPage />} />
          <Route path="manage/events/:eventId/entries" element={<OrganizerEntriesPage />} />
        </Route>
        <Route element={<ProtectedRoute roles={['participant']} />}>
          <Route path="profile" element={<ProfilePage />} />
          <Route path="my-entries" element={<MyEntriesPage />} />
          <Route path="my-teams" element={<MyTeamsPage />} />
          <Route path="notifications" element={<NotificationsPage />} />
        </Route>
        <Route element={<ProtectedRoute roles={['admin']} />}>
          <Route path="users" element={<UsersPage />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>
        <Route element={<ProtectedRoute roles={['judge']} />}>
          <Route path="judging" element={<JudgePage />} />
        </Route>
        <Route path="404" element={<NotFoundPage />} />
        <Route path="*" element={<Navigate to="/404" replace />} />
      </Route>
    </Routes>
  )
}

export default App

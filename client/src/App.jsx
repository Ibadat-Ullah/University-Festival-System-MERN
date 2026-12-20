import { Navigate, Route, Routes } from 'react-router-dom'
import AppLayout from './components/AppLayout.jsx'
import ProtectedRoute from './components/ProtectedRoute.jsx'
import DashboardPage from './pages/DashboardPage.jsx'
import AdminPaymentsPage from './pages/AdminPaymentsPage.jsx'
import AdminAppealsPage from './pages/AdminAppealsPage.jsx'
import AdminRefundsPage from './pages/AdminRefundsPage.jsx'
import AdminFinancialReportsPage from './pages/AdminFinancialReportsPage.jsx'
import AdminAuditPage from './pages/AdminAuditPage.jsx'
import EventsPage from './pages/EventsPage.jsx'
import EventDetailsPage from './pages/EventDetailsPage.jsx'
import FestivalProgramPage from './pages/FestivalProgramPage.jsx'
import LoginPage from './pages/LoginPage.jsx'
import JudgePage from './pages/JudgePage.jsx'
import ManageEventsPage from './pages/ManageEventsPage.jsx'
import OrganizerAttendancePage from './pages/OrganizerAttendancePage.jsx'
import MyEntriesPage from './pages/MyEntriesPage.jsx'
import MyTimetablePage from './pages/MyTimetablePage.jsx'
import MyTeamsPage from './pages/MyTeamsPage.jsx'
import NotificationsPage from './pages/NotificationsPage.jsx'
import NotFoundPage from './pages/NotFoundPage.jsx'
import OrganizerEntriesPage from './pages/OrganizerEntriesPage.jsx'
import OrganizerResultsPage from './pages/OrganizerResultsPage.jsx'
import ProfilePage from './pages/ProfilePage.jsx'
import RegisterPage from './pages/RegisterPage.jsx'
import SettingsPage from './pages/SettingsPage.jsx'
import UsersPage from './pages/UsersPage.jsx'
import VenueManagementPage from './pages/VenueManagementPage.jsx'
import ResultsPage from './pages/ResultsPage.jsx'

function App() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<DashboardPage />} />
        <Route path="events" element={<EventsPage />} />
        <Route path="events/:eventId" element={<EventDetailsPage />} />
        <Route path="program" element={<FestivalProgramPage />} />
        <Route path="results" element={<ResultsPage />} />
        <Route path="login" element={<LoginPage />} />
        <Route path="register" element={<RegisterPage />} />
        <Route element={<ProtectedRoute roles={['organizer']} />}>
          <Route path="manage/events" element={<ManageEventsPage />} />
          <Route path="manage/enrollment" element={<OrganizerEntriesPage />} />
          <Route path="manage/events/:eventId/entries" element={<OrganizerEntriesPage />} />
          <Route path="manage/events/:eventId/attendance" element={<OrganizerAttendancePage />} />
          <Route path="manage/events/:eventId/results" element={<OrganizerResultsPage />} />
        </Route>
        <Route element={<ProtectedRoute roles={['participant']} />}>
          <Route path="profile" element={<ProfilePage />} />
          <Route path="my-entries" element={<MyEntriesPage />} />
          <Route path="my-timetable" element={<MyTimetablePage />} />
          <Route path="my-teams" element={<MyTeamsPage />} />
          <Route path="notifications" element={<NotificationsPage />} />
        </Route>
        <Route element={<ProtectedRoute roles={['admin']} />}>
          <Route path="users" element={<UsersPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="admin/venues" element={<VenueManagementPage />} />
          <Route path="admin/payments" element={<AdminPaymentsPage />} />
          <Route path="admin/refunds" element={<AdminRefundsPage />} />
          <Route path="admin/appeals" element={<AdminAppealsPage />} />
          <Route path="admin/reports" element={<AdminFinancialReportsPage />} />
          <Route path="admin/audit" element={<AdminAuditPage />} />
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

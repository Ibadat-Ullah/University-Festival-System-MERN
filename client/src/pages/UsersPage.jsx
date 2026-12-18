import { useEffect, useState } from 'react'
import { Plus, ShieldCheck, Users } from 'lucide-react'
import Button from '../components/Button.jsx'
import Card from '../components/Card.jsx'
import DataTable from '../components/DataTable.jsx'
import Modal from '../components/Modal.jsx'
import PageHeader from '../components/PageHeader.jsx'
import StaffAccountForm from '../components/StaffAccountForm.jsx'
import StatCard from '../components/StatCard.jsx'
import api from '../services/api.js'
import useAuth from '../contexts/useAuth.js'

const roles = ['participant', 'organizer', 'admin', 'judge']

function UsersPage() {
  const { user: currentUser } = useAuth()
  const [users, setUsers] = useState([])
  const [stats, setStats] = useState(null)
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const [loading, setLoading] = useState(true)
  const [savingId, setSavingId] = useState('')
  const [error, setError] = useState('')
  const [statsError, setStatsError] = useState('')
  const [message, setMessage] = useState('')
  const [createOpen, setCreateOpen] = useState(false)

  useEffect(() => {
    let active = true
    api
      .get('/users', {
        params: {
          limit: 100,
          search: search || undefined,
          role: roleFilter || undefined,
        },
      })
      .then(({ data }) => {
        if (active) {
          setUsers(data.users)
          setError('')
        }
      })
      .catch((requestError) => {
        if (active) {
          setError(
            requestError.response?.data?.error?.message ||
              'Unable to load user accounts.',
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [refreshKey, roleFilter, search])

  useEffect(() => {
    let active = true
    api
      .get('/users/stats')
      .then(({ data }) => {
        if (active) {
          setStats(data.stats)
          setStatsError('')
        }
      })
      .catch((requestError) => {
        if (active) {
          setStatsError(
            requestError.response?.data?.error?.message ||
              'Unable to load account statistics.',
          )
        }
      })
    return () => {
      active = false
    }
  }, [refreshKey])

  function refreshData() {
    setLoading(true)
    setRefreshKey((current) => current + 1)
  }

  async function createStaffAccount(values) {
    setError('')
    setMessage('')
    await api.post('/users/staff', values)
    setCreateOpen(false)
    setMessage(`${values.role === 'judge' ? 'Judge' : 'Organizer'} account created.`)
    refreshData()
  }

  async function updateRole(account, role) {
    setSavingId(account._id)
    setError('')
    setMessage('')
    try {
      const { data } = await api.patch(`/users/${account._id}/role`, { role })
      setUsers((current) =>
        current.map((item) => (item._id === account._id ? data.user : item)),
      )
      setMessage(`Updated ${account.name}'s role to ${role}.`)
      setRefreshKey((current) => current + 1)
    } catch (requestError) {
      setError(
        requestError.response?.data?.error?.message ||
          'Unable to update this user role.',
      )
    } finally {
      setSavingId('')
    }
  }

  const columns = [
    {
      key: 'name',
      label: 'Account',
      render: (account) => (
        <div>
          <p className="font-semibold text-navy-950">{account.name}</p>
          <p className="mt-1 text-xs text-slate-500">{account.email}</p>
        </div>
      ),
    },
    {
      key: 'role',
      label: 'Festival role',
      render: (account) => (
        <span className="inline-flex items-center gap-2 rounded-full bg-slate-100 px-3 py-1.5 text-xs font-semibold capitalize text-slate-700">
          <ShieldCheck size={14} aria-hidden="true" />
          {account.role}
        </span>
      ),
    },
    {
      key: 'manage',
      label: 'Change role',
      render: (account) => (
        <div className="flex min-w-48 items-center gap-2">
          <label className="sr-only" htmlFor={`role-${account._id}`}>
            Role for {account.name}
          </label>
          <select
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm capitalize text-navy-950 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100 disabled:bg-slate-100"
            disabled={account._id === currentUser?._id || savingId === account._id}
            id={`role-${account._id}`}
            onChange={(event) => updateRole(account, event.target.value)}
            value={account.role}
          >
            {roles.map((role) => (
              <option className="capitalize" key={role} value={role}>
                {role}
              </option>
            ))}
          </select>
          {savingId === account._id && (
            <span className="text-xs text-slate-500">Saving…</span>
          )}
        </div>
      ),
    },
  ]

  return (
    <section>
      <PageHeader
        eyebrow="Administrator"
        title="User access"
        description="Review accounts, create organizer and judge access, and manage festival roles."
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus size={17} aria-hidden="true" />
            Create staff account
          </Button>
        }
      />
      {error && (
        <p
          className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          role="alert"
        >
          {error}
        </p>
      )}
      {statsError && (
        <p
          className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          role="alert"
        >
          {statsError}
        </p>
      )}
      {message && (
        <p
          className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
          role="status"
        >
          {message}
        </p>
      )}

      {stats && (
        <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          <StatCard icon={Users} label="Total accounts" value={stats.total} />
          <StatCard icon={Users} label="Participants" value={stats.participant} />
          <StatCard icon={ShieldCheck} label="Organizers" value={stats.organizer} />
          <StatCard icon={ShieldCheck} label="Judges" value={stats.judge} />
          <StatCard icon={ShieldCheck} label="Administrators" value={stats.admin} />
        </div>
      )}

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
              <Users size={19} aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-bold text-navy-950">Festival accounts</h2>
              <p className="text-xs text-slate-500">
                Public sign-up always creates a participant account.
              </p>
            </div>
          </div>
          <div className="flex w-full flex-wrap gap-3 sm:w-auto">
            <label className="sr-only" htmlFor="user-search">
              Search users
            </label>
            <input
              className="min-w-52 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100 sm:flex-none"
              id="user-search"
              onChange={(event) => {
                setLoading(true)
                setSearch(event.target.value)
              }}
              placeholder="Search name or email"
              type="search"
              value={search}
            />
            <label className="sr-only" htmlFor="role-filter">
              Filter by role
            </label>
            <select
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm capitalize outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100"
              id="role-filter"
              onChange={(event) => {
                setLoading(true)
                setRoleFilter(event.target.value)
              }}
              value={roleFilter}
            >
              <option value="">All roles</option>
              {roles.map((role) => (
                <option className="capitalize" key={role} value={role}>
                  {role}
                </option>
              ))}
            </select>
          </div>
        </div>
        {loading ? (
          <p className="px-5 py-12 text-center text-sm text-slate-500">
            Loading accounts…
          </p>
        ) : (
          <DataTable
            columns={columns}
            emptyMessage="No matching accounts."
            rows={users}
          />
        )}
      </Card>
      <div className="mt-4 flex items-start gap-2 text-xs leading-5 text-slate-500">
        <ShieldCheck className="mt-0.5 shrink-0 text-teal-700" size={15} aria-hidden="true" />
        Your own administrator role is locked to prevent accidental loss of access.
      </div>

      {createOpen && (
        <Modal
          onClose={() => setCreateOpen(false)}
          title="Create organizer or judge account"
          size="max-w-xl"
        >
          <StaffAccountForm
            onCancel={() => setCreateOpen(false)}
            onSubmit={createStaffAccount}
          />
        </Modal>
      )}
    </section>
  )
}

export default UsersPage

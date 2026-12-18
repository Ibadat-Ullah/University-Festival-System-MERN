import { useEffect, useMemo, useState } from 'react'
import AuthContext from '../contexts/authContext.js'
import api from '../services/api.js'

function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [sessionError, setSessionError] = useState('')

  useEffect(() => {
    let active = true

    api
      .get('/auth/me')
      .then(({ data }) => {
        if (active) setUser(data.user)
      })
      .catch((error) => {
        if (active && error.response?.status !== 401) {
          setSessionError(
            error.response?.data?.error?.message ||
              'Unable to verify your sign-in session.',
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [])

  async function login(credentials) {
    const { data } = await api.post('/auth/login', credentials)
    setUser(data.user)
    setSessionError('')
    return data.user
  }

  async function register(details) {
    const { data } = await api.post('/auth/register', details)
    setUser(data.user)
    setSessionError('')
    return data.user
  }

  async function updateProfile(details) {
    const { data } = await api.patch('/auth/me', details)
    setUser(data.user)
    return data.user
  }

  async function logout() {
    await api.post('/auth/logout')
    setUser(null)
  }

  const value = useMemo(
    () => ({ user, loading, sessionError, login, register, updateProfile, logout }),
    [user, loading, sessionError],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export default AuthProvider

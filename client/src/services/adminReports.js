import api from './api.js'

export async function fetchFinancialReport(params = {}) {
  const { data } = await api.get('/reports/financial', { params })
  return data
}

export async function fetchFinancialHistory(params = {}) {
  const { data } = await api.get('/payments/history', { params })
  return data
}

export async function fetchAuditRecords(params = {}) {
  const { data } = await api.get('/audit', { params })
  return data
}

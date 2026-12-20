import api from './api.js'

export async function fetchAdminPayments(params = {}) {
  const { data } = await api.get('/payments', { params })
  return data
}

export async function decideAdminPayment(submissionId, decision, reason, idempotencyKey) {
  const { data } = await api.post(`/payments/${submissionId}/decision`, {
    decision,
    ...(reason ? { reason } : {}),
    idempotencyKey,
  })
  return data
}

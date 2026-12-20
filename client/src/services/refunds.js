import api from './api.js'

export async function fetchAdminRefunds({ state = 'current', page = 1, limit = 30 } = {}) {
  const { data } = await api.get('/refunds', {
    params: { state, page, limit },
  })
  return data
}

export async function recordRefundInstallment(
  entryId,
  { transactionId, amountPkr, idempotencyKey },
) {
  const { data } = await api.post(`/entries/${entryId}/refunds`, {
    transactionId,
    amountPkr,
    idempotencyKey,
  })
  return data
}

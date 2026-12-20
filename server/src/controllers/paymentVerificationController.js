const paymentVerificationService = require("../services/paymentVerificationService");
const adminReportService = require("../services/adminReportService");
const asyncHandler = require("../utils/asyncHandler");

const listPaymentSubmissions = asyncHandler(async (req, res) => {
  res.json(
    await paymentVerificationService.listPaymentSubmissions(req.query, req.user),
  );
});

const getFinancialHistory = asyncHandler(async (req, res) => {
  res.json(await adminReportService.getFinancialHistory(req.query, req.user));
});

const decidePayment = asyncHandler(async (req, res) => {
  const result = await paymentVerificationService.decidePayment(
    req.params.submissionId,
    req.body,
    req.user,
  );
  const { verification, replayed } = result;
  res.status(replayed ? 200 : 201).json({
    verification: {
      id: String(verification._id),
      paymentSubmission: String(verification.paymentSubmission),
      decision: verification.decision,
      reason: verification.reason,
      decidedBy: String(verification.decidedBy),
      festivalAt: verification.festivalAt,
    },
    replayed,
  });
});

module.exports = {
  decidePayment,
  getFinancialHistory,
  listPaymentSubmissions,
};

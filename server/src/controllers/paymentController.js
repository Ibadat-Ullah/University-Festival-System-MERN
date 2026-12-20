const paymentSubmissionService = require("../services/paymentSubmissionService");
const asyncHandler = require("../utils/asyncHandler");

const getEntryStatement = asyncHandler(async (req, res) => {
  res.json(
    await paymentSubmissionService.getEntryStatement(
      req.params.entryId,
      req.user,
    ),
  );
});

const submitPayment = asyncHandler(async (req, res) => {
  const result = await paymentSubmissionService.submitPayment(
    req.params.entryId,
    req.body,
    req.user,
  );
  const { paymentSubmission, replayed } = result;
  res.status(replayed ? 200 : 201).json({
    paymentSubmission: {
      id: String(paymentSubmission._id),
      reference: paymentSubmission.reference,
      amountPkr: paymentSubmission.amountPkr,
      status: paymentSubmission.status,
      submittedAt: paymentSubmission.submittedAt,
    },
    replayed,
  });
});

module.exports = { getEntryStatement, submitPayment };

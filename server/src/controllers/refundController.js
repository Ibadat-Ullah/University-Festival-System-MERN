const refundService = require("../services/refundService");
const asyncHandler = require("../utils/asyncHandler");

const listRefundEntitlements = asyncHandler(async (req, res) => {
  res.json(await refundService.listRefundEntitlements(req.query, req.user));
});

const recordRefundInstallment = asyncHandler(async (req, res) => {
  const result = await refundService.recordRefundInstallment(
    req.params.entryId,
    req.body,
    req.user,
  );
  res.status(result.replayed ? 200 : 201).json({
    installment: result.installment,
    replayed: result.replayed,
  });
});

module.exports = { listRefundEntitlements, recordRefundInstallment };

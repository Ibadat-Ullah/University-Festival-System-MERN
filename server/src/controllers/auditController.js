const auditService = require("../services/auditService");
const asyncHandler = require("../utils/asyncHandler");

const listAuditRecords = asyncHandler(async (req, res) => {
  res.json(await auditService.listAuditRecords(req.query, req.user));
});

module.exports = { listAuditRecords };

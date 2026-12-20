const adminReportService = require("../services/adminReportService");
const asyncHandler = require("../utils/asyncHandler");

const getFinancialReport = asyncHandler(async (req, res) => {
  res.json(await adminReportService.getFinancialReport(req.query, req.user));
});

const getFinancialHistory = asyncHandler(async (req, res) => {
  res.json(await adminReportService.getFinancialHistory(req.query, req.user));
});

module.exports = {
  getFinancialHistory,
  getFinancialReport,
};
